/**
 * Public company / candidate profile fields as "All filters" controls, for
 * the companies and talent directory page functions.
 */
import { getBoard } from '../lib/board';
import { tryGetRequest } from '../lib/current-request.server';
import { getDataSource } from '../lib/data-source.server';
import { hasPersonalizedHeaders } from '../lib/personalized-headers';
import { createRequestMemo } from '../lib/request-memo';
import { createSettledCache } from '../lib/settled-cache';

import {
  customFieldFiltersOrUndefined,
  hasCustomFieldSearch,
  resolveCustomFieldFilters,
  toCustomFilterFields,
  type CustomFieldSearch,
  type CustomFilterField,
} from '@/lib/custom-field-filters';
import type { CustomFieldFilter, ProfileFieldEntity } from '@cavuno/board';

const PROFILE_FILTER_FIELDS_TTL_MS = 60_000;

const profileFilterFieldsCache = createSettledCache<
  string,
  CustomFilterField[]
>({
  ttlMs: PROFILE_FILTER_FIELDS_TTL_MS,
  maxEntries: 8,
});
const requestProfileFilterFields =
  createRequestMemo<Promise<CustomFilterField[]>>();

/**
 * The section is an enhancement of the listing: when the definitions cannot
 * be read, the page renders without it (and ignores `cf.*` parameters)
 * instead of failing, like the optional market chips beside it.
 */
async function readProfileFilterFields(
  entity: ProfileFieldEntity,
  headers: Record<string, string>,
): Promise<CustomFilterField[]> {
  if (hasPersonalizedHeaders(headers)) {
    try {
      const fields = await getBoard().profileFields.retrieve(entity, {
        headers,
      });
      return toCustomFilterFields(fields.definitions);
    } catch {
      return [];
    }
  }

  const cacheKey = `${getDataSource()}:${entity}`;
  const cached = profileFilterFieldsCache.get(cacheKey);
  if (cached) return cached;

  const fetchFields = async (): Promise<CustomFilterField[]> => {
    const readAt = Date.now();
    try {
      const fields = await getBoard().profileFields.retrieve(entity, {
        headers,
      });
      const resolved = toCustomFilterFields(fields.definitions);
      profileFilterFieldsCache.set(cacheKey, resolved, readAt);
      return resolved;
    } catch {
      return [];
    }
  };

  const scope = tryGetRequest();
  if (!scope) return fetchFields();
  return requestProfileFilterFields.getOrCreate(scope, cacheKey, fetchFields);
}

/**
 * Start the definitions read and resolve the URL's `cf.*` parameters into
 * API clauses. Only a URL that carries parameters waits for the definitions
 * before the listing request; otherwise both run in parallel.
 */
export async function profileCustomFilters(
  entity: ProfileFieldEntity,
  search: CustomFieldSearch | undefined,
  headers: Record<string, string>,
): Promise<{
  fields: Promise<CustomFilterField[]>;
  clauses: CustomFieldFilter[] | undefined;
}> {
  const fields = readProfileFilterFields(entity, headers);
  if (!hasCustomFieldSearch(search)) return { fields, clauses: undefined };
  return {
    fields,
    clauses: customFieldFiltersOrUndefined(
      resolveCustomFieldFilters(await fields, search),
    ),
  };
}
