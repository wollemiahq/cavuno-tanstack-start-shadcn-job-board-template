import { isJobLocationInScope } from '@cavuno/board/paths';

import { jobLandingConsolidation } from '../lib/job-landing';
import { isWorkArrangementSlug } from '../lib/work-arrangement';

import type {
  PublicBoard,
  PublicPlace,
  TaxonomyResolution,
} from '@cavuno/board';

/** Directory rows include remote-only countries. They are places, not the
 * reserved Remote page. Never mutate the shared, unfiltered search tree. */
export function jobLocationLinks(board: PublicBoard, places: PublicPlace[]) {
  const scope = board.jobLocationScope;
  const map = jobLandingConsolidation(board);
  if (!scope) return { places, consolidation: map, allowed: undefined };

  const allowed = new Set<string>();
  const visible = places.filter((place) => {
    if (
      isWorkArrangementSlug(place.canonicalSlug ?? place.slug ?? undefined) ||
      !isJobLocationInScope(scope, place)
    )
      return false;
    if (place.slug && !isWorkArrangementSlug(place.slug))
      allowed.add(place.slug);
    if (place.canonicalSlug) allowed.add(place.canonicalSlug);
    return true;
  });
  // Check both ends of every step, including chains and translated slugs.
  const consolidation = map && {
    places: Object.fromEntries(
      Object.entries(map.places).filter(
        ([from, to]) => allowed.has(from) && (to === null || allowed.has(to)),
      ),
    ),
  };
  return { places: visible, consolidation, allowed };
}

export function jobLocationPageLinks(
  board: PublicBoard,
  tree: { data: PublicPlace[] } | null,
  place: TaxonomyResolution,
  arrangement: string | null,
) {
  const { places, consolidation, allowed } = jobLocationLinks(
    board,
    tree?.data ?? [],
  );
  const scope = board.jobLocationScope;
  const outside =
    !!scope &&
    !arrangement &&
    (place.geo?.countryCode || place.geo?.regionCode
      ? !isJobLocationInScope(scope, place.geo)
      : !allowed?.has(place.canonicalSlug));
  // Suggested settlements aren't in the directory; their resolution supplies
  // ancestor slugs, but only directory rows establish the ancestors' scope.
  const current =
    allowed && place.ancestors
      ? {
          ...place,
          ancestors: place.ancestors.map((ancestor) =>
            ancestor.canonicalSlug && !allowed.has(ancestor.canonicalSlug)
              ? { ...ancestor, canonicalSlug: null }
              : ancestor,
          ),
        }
      : place;
  return {
    places,
    current,
    allowed,
    outside,
    consolidation: outside ? undefined : consolidation,
  };
}
