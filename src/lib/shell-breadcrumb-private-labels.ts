import { m } from '../paraglide/messages';

import type { ShellBreadcrumbPrivateLabels } from './shell-breadcrumb';

/**
 * Private/auth breadcrumb segment labels — loaded lazily only when visiting a
 * private or auth pathname so public pages never bundle these messages in the
 * shared root shell.
 */
export function resolvePrivateBreadcrumbLabels(): ShellBreadcrumbPrivateLabels {
  return {
    account: m.accountHome_title(),
    profile: m.accountShell_profileNav(),
    savedJobs: m.accountShell_savedJobsNav(),
    recommendedJobs: m.accountShell_recommendedJobsNav(),
    jobAlerts: m.accountShell_jobAlertsNav(),
    applications: m.accountShell_applicationsNav(),
    applicants: m.employerApplicants_title(),
    subscription: m.accountShell_subscriptionNav(),
    settings: m.accountShell_settingsNav(),
    messages: m.messagesPage_title(),
    signIn: m.siteHeader_signInLabel(),
    signUp: m.siteHeader_signUpLabel(),
    authJoin: m.authJoin_title(),
    authForgotPassword: m.authForgotPassword_title(),
    authResetPassword: m.authResetPassword_title(),
    authMagicLink: m.authMagicLink_title(),
    authVerifyEmail: m.authVerifyEmail_title(),
    postJob: m.siteHeader_postJobLabel(),
    companyProfile: m.accountShell_companyProfileNav(),
    companyMembers: m.accountShell_membersNav(),
    employerDashboard: m.employerDashboard_title(),
    authConfirmEmailChange: m.authConfirmEmailChange_title(),
    authOauthComplete: m.authOauthComplete_title(),
    employerInviteAccept: m.employerInviteAccept_title(),
    mcpConsent: m.mcpConsent_title(),
  };
}
