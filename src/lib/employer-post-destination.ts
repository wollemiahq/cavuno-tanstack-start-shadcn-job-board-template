/**
 * Where a signed-in employer should post a job.
 *
 * The public `/post` wizard is the anonymous/guest surface. A manager with an
 * approved company posts from `/employers/companies/$slug/jobs/new` (billing
 * credits live there). Several companies means they pick one on the dashboard
 * first. `memberships === null` means the chrome session has not loaded
 * companies yet — callers must not treat that as "has none".
 */
export type EmployerPostDestination =
  | { kind: 'pending' }
  | { kind: 'stay' }
  | { kind: 'dashboard' }
  | { kind: 'onboarding'; slug: string }
  | { kind: 'company'; slug: string };

export function isCompanyWorkspaceReady(membership: {
  status: string;
  company: {
    slug: string | null;
    accountType?: string | null;
    agencyApprovalStatus?: string | null;
  };
}): boolean {
  if (membership.status !== 'approved' || !membership.company.slug) {
    return false;
  }
  if (
    membership.company.accountType === 'recruitment_agency' &&
    membership.company.agencyApprovalStatus !== 'approved'
  ) {
    return false;
  }
  return true;
}

export function employerPostDestination(
  user: { emailVerified: boolean } | null,
  memberships: Array<{
    status: string;
    company: {
      slug: string | null;
      accountType?: string | null;
      agencyApprovalStatus?: string | null;
    };
  }> | null,
): EmployerPostDestination {
  if (!user) return { kind: 'stay' };
  if (user.emailVerified && memberships === null) return { kind: 'pending' };
  const all = memberships ?? [];
  const slugs = all.flatMap((membership) =>
    isCompanyWorkspaceReady(membership) && membership.company.slug
      ? [membership.company.slug]
      : [],
  );
  if (slugs.length === 1) {
    const slug = slugs[0];
    if (slug) return { kind: 'company', slug };
  }
  if (slugs.length > 1) return { kind: 'dashboard' };
  const pendingAgency = all.find(
    (membership) =>
      membership.status === 'approved' &&
      membership.company.slug &&
      membership.company.accountType === 'recruitment_agency' &&
      membership.company.agencyApprovalStatus !== 'approved',
  );
  if (pendingAgency?.company.slug) {
    return { kind: 'onboarding', slug: pendingAgency.company.slug };
  }
  return { kind: 'stay' };
}
