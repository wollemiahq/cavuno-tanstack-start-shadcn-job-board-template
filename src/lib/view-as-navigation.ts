import { sampleFrom, VIEW_AS_PARAM, type ViewAs } from './view-as';

type Scenario = ViewAs['scenario'];

export function incompatiblePage(path: string, scenario: Scenario) {
  if (
    /^\/(auth|authorize|password|apply|alerts|email-preferences|subscribe|purchases)(\/|$)/i.test(
      path,
    )
  )
    return true;
  if (/^\/(employer(?:\/|$)|employers\/.+)/i.test(path)) {
    return (
      !scenario.startsWith('employer-') ||
      (scenario === 'employer-new' && /^\/employers\/companies\//i.test(path))
    );
  }
  if (
    /^\/(saved-jobs|matches|me\/(applications|alerts)|account\/access)(\/|$)/i.test(
      path,
    )
  ) {
    return !scenario.startsWith('candidate-');
  }
  return (
    scenario === 'guest' &&
    /^\/(account|settings|me|messages)(\/|$)/i.test(path)
  );
}

export function switchScenario(url: URL, path: string, scenario: Scenario) {
  // Company and job slugs belong to one board only.
  const wasSample = Boolean(sampleFrom(url.searchParams.get(VIEW_AS_PARAM)));
  if (
    wasSample !== (scenario !== 'guest') &&
    /^\/companies\/[^/]+/.test(path)
  ) {
    url = new URL(
      /^\/companies\/[^/]+\/jobs(\/|$)/.test(path) ? '/jobs' : '/companies',
      url,
    );
  }
  // Never carry account-specific IDs, checkout or authentication state
  // into another identity. Public pages retain their filters and anchor.
  if (
    incompatiblePage(path, scenario) ||
    /^\/(messages\/.+|employers\/(companies|onboarding|invites|client-requests)|post\/.+)/i.test(
      path,
    )
  ) {
    url = new URL('/', url);
  }
  if (scenario === 'guest') url.searchParams.delete(VIEW_AS_PARAM);
  else url.searchParams.set(VIEW_AS_PARAM, scenario);
  return url;
}
