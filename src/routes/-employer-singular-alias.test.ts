import { isRedirect } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';

import { Route as ApplicantsAliasRoute } from './employer.$slug.jobs.$jobId.applicants';
import { Route as StripeSuccessRoute } from './employer.$slug.jobs.index';
import { Route as StripeBackRoute } from './employer.$slug.jobs.new';
import { Route as DashboardAliasRoute } from './employer.index';
import { Route as InviteAliasRoute } from './employer.invites.accept';

function location(pathname: string, searchStr: string) {
  return {
    href: `${pathname}${searchStr}`,
    pathname,
    search: {},
    searchStr,
    state: { __TSR_index: 0 },
    hash: '',
    publicHref: `${pathname}${searchStr}`,
    external: false,
  };
}

function runInviteBeforeLoad(pathname: string, searchStr: string) {
  const beforeLoad = InviteAliasRoute.options.beforeLoad;
  if (!beforeLoad) throw new Error('invite alias needs beforeLoad');
  try {
    return beforeLoad({
      abortController: new AbortController(),
      preload: false,
      params: {},
      search: {},
      context: { origin: 'https://careers.acme.test' },
      location: location(pathname, searchStr),
      navigate: () => {
        throw new Error('alias beforeLoad must redirect declaratively');
      },
      buildLocation: () => {
        throw new Error('alias beforeLoad must not build a location');
      },
      cause: 'enter',
      matches: [],
      routeId: '/employer/invites/accept',
    });
  } catch (error) {
    return error;
  }
}

function runStripeBackBeforeLoad(pathname: string, searchStr: string) {
  const beforeLoad = StripeBackRoute.options.beforeLoad;
  if (!beforeLoad) throw new Error('stripe-back alias needs beforeLoad');
  const slug = pathname.split('/')[2] ?? '';
  try {
    return beforeLoad({
      abortController: new AbortController(),
      preload: false,
      params: { slug },
      search: {},
      context: { origin: 'https://careers.acme.test' },
      location: location(pathname, searchStr),
      navigate: () => {
        throw new Error('alias beforeLoad must redirect declaratively');
      },
      buildLocation: () => {
        throw new Error('alias beforeLoad must not build a location');
      },
      cause: 'enter',
      matches: [],
      routeId: '/employer/$slug/jobs/new',
    });
  } catch (error) {
    return error;
  }
}

function runStripeSuccessBeforeLoad(pathname: string, searchStr: string) {
  const beforeLoad = StripeSuccessRoute.options.beforeLoad;
  if (!beforeLoad) throw new Error('stripe-success alias needs beforeLoad');
  const slug = pathname.split('/')[2] ?? '';
  try {
    return beforeLoad({
      abortController: new AbortController(),
      preload: false,
      params: { slug },
      search: {},
      context: { origin: 'https://careers.acme.test' },
      location: location(pathname, searchStr),
      navigate: () => {
        throw new Error('alias beforeLoad must redirect declaratively');
      },
      buildLocation: () => {
        throw new Error('alias beforeLoad must not build a location');
      },
      cause: 'enter',
      matches: [],
      routeId: '/employer/$slug/jobs/',
    });
  } catch (error) {
    return error;
  }
}

function runDashboardBeforeLoad(pathname: string, searchStr: string) {
  const beforeLoad = DashboardAliasRoute.options.beforeLoad;
  if (!beforeLoad) throw new Error('dashboard alias needs beforeLoad');
  try {
    return beforeLoad({
      abortController: new AbortController(),
      preload: false,
      params: {},
      search: {},
      context: { origin: 'https://careers.acme.test' },
      location: location(pathname, searchStr),
      navigate: () => {
        throw new Error('alias beforeLoad must redirect declaratively');
      },
      buildLocation: () => {
        throw new Error('alias beforeLoad must not build a location');
      },
      cause: 'enter',
      matches: [],
      routeId: '/employer/',
    });
  } catch (error) {
    return error;
  }
}

function runApplicantsBeforeLoad(pathname: string, searchStr: string) {
  const beforeLoad = ApplicantsAliasRoute.options.beforeLoad;
  if (!beforeLoad) throw new Error('applicants alias needs beforeLoad');
  const [, , slug = '', , jobId = ''] = pathname.split('/');
  try {
    return beforeLoad({
      abortController: new AbortController(),
      preload: false,
      params: { slug, jobId },
      search: {},
      context: { origin: 'https://careers.acme.test' },
      location: location(pathname, searchStr),
      navigate: () => {
        throw new Error('alias beforeLoad must redirect declaratively');
      },
      buildLocation: () => {
        throw new Error('alias beforeLoad must not build a location');
      },
      cause: 'enter',
      matches: [],
      routeId: '/employer/$slug/jobs/$jobId/applicants',
    });
  } catch (error) {
    return error;
  }
}

describe('/employer singular aliases', () => {
  it('308s invite accept onto /employers/invites/accept with the token', () => {
    const result = runInviteBeforeLoad(
      '/employer/invites/accept',
      '?token=tok-1',
    );
    expect(isRedirect(result)).toBe(true);
    if (!isRedirect(result)) return;
    expect(result.options).toMatchObject({
      href: '/employers/invites/accept?token=tok-1',
      statusCode: 308,
    });
  });

  it.each(['', '?__cavuno_view_as=employer-admin'])(
    'preserves the dashboard search on the employer redirect: %s',
    (search) => {
      const result = runDashboardBeforeLoad('/employer', search);
      expect(isRedirect(result)).toBe(true);
      if (!isRedirect(result)) return;
      expect(result.options).toMatchObject({
        href: `/employers/dashboard${search}`,
        statusCode: 308,
      });
    },
  );

  it('308s the new-application email link onto the applicant pipeline', () => {
    const result = runApplicantsBeforeLoad(
      '/employer/acme/jobs/job-1/applicants',
      '',
    );
    expect(isRedirect(result)).toBe(true);
    if (!isRedirect(result)) return;
    expect(result.options).toMatchObject({
      href: '/employers/companies/acme/jobs/job-1/applicants',
      statusCode: 308,
    });
  });

  it('308s Stripe back onto /employers/companies/{slug}/jobs/new', () => {
    const result = runStripeBackBeforeLoad(
      '/employer/cjj-starter-r3-co/jobs/new',
      '',
    );
    expect(isRedirect(result)).toBe(true);
    if (!isRedirect(result)) return;
    expect(result.options).toMatchObject({
      href: '/employers/companies/cjj-starter-r3-co/jobs/new',
      statusCode: 308,
    });
  });

  it('keeps checkout search on the Stripe back alias', () => {
    const result = runStripeBackBeforeLoad(
      '/employer/acme/jobs/new',
      '?session_id=cs_test_1',
    );
    expect(isRedirect(result)).toBe(true);
    if (!isRedirect(result)) return;
    expect(result.options).toMatchObject({
      href: '/employers/companies/acme/jobs/new?session_id=cs_test_1',
      statusCode: 308,
    });
  });
  it('308s the Stripe SUCCESS return onto the company workspace', () => {
    const result = runStripeSuccessBeforeLoad(
      '/employer/acme/jobs',
      '?checkout_success=1&job_id=job-1',
    );
    expect(isRedirect(result)).toBe(true);
    if (!isRedirect(result)) return;
    expect(result.options).toMatchObject({
      href: '/employers/companies/acme?checkout_success=1&job_id=job-1',
      statusCode: 308,
    });
  });

  it('keeps the success alias distinct from the /jobs/new cancel alias', () => {
    const success = runStripeSuccessBeforeLoad('/employer/acme/jobs', '');
    const cancel = runStripeBackBeforeLoad('/employer/acme/jobs/new', '');
    expect(isRedirect(success) && isRedirect(cancel)).toBe(true);
    if (!isRedirect(success) || !isRedirect(cancel)) return;
    expect(success.options.href).toBe('/employers/companies/acme');
    expect(cancel.options.href).toBe('/employers/companies/acme/jobs/new');
  });
});
