import { tryGetRequest } from './current-request.server';
import { canonicalPathname } from './localized-path';
import {
  enabledScenarios,
  sampleFrom,
  VIEW_AS_HEADER,
  VIEW_AS_PARAM,
  type Sample,
  type ViewAs,
} from './view-as';
import { incompatiblePage } from './view-as-navigation';

type SampleView = ViewAs & { scenario: Sample; board: string };
const samples = new WeakMap<Request, SampleView>();

export function currentSample() {
  const request = tryGetRequest();
  return request && samples.get(request);
}

export function requestedSample(request: Request, parsedUrl?: URL) {
  const url = parsedUrl ?? new URL(request.url);
  if (url.pathname.startsWith('/_serverFn/')) {
    return sampleFrom(request.headers.get(VIEW_AS_HEADER));
  }
  if (!url.search) return undefined;
  return sampleFrom(url.searchParams.get(VIEW_AS_PARAM));
}

/** Validate against the *real* board before any shadow loader runs. */
export function activateSample(
  request: Request,
  board: string,
  scenario: Sample,
  features: Parameters<typeof enabledScenarios>[0],
  handlerType: 'router' | 'serverFn',
): Response | undefined {
  const scenarios = enabledScenarios(features);
  const enabled = scenarios.includes(scenario);
  if (!enabled && handlerType !== 'router')
    return new Response(null, { status: 403 });
  if (
    !enabled ||
    (handlerType === 'router' &&
      incompatiblePage(
        canonicalPathname(new URL(request.url).pathname),
        scenario,
      ))
  ) {
    // The sandbox forwards an internal origin. Let the browser resolve the
    // path against the public preview origin, which the Builder can frame.
    return new Response(null, {
      status: 302,
      headers: { Location: enabled ? `/?${VIEW_AS_PARAM}=${scenario}` : '/' },
    });
  }
  samples.set(request, { board, scenario, scenarios });
}
