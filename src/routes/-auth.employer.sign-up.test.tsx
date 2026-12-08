import { isRedirect } from '@tanstack/react-router';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  EmployerSignUpView,
  loadEmployerSignUp,
} from './-auth.employer.sign-up';

import { buildVerifyEmailRedirectPath } from '@/lib/candidate-return-to';
// @vitest-environment jsdom
import { canonicalPathname, localizePath } from '@/lib/localized-path';
import { m } from '@/paraglide/messages';
import { renderRouted } from '@/test/render-routed';

const mocks = {
  getBoardContext: vi.fn(),
  getOAuthAuthorizationUrl: vi.fn(),
  getSessionUser: vi.fn(),
  invalidate: vi.fn(),
  signUpEmployer: vi.fn(),
};

afterEach(() => {
  // The HTML fallback must keep credentials and personal data out of GET URLs.
  for (const input of document.querySelectorAll<HTMLInputElement>(
    'input[type="password"], input[autocomplete="one-time-code"], input[type="email"], textarea[name="coverLetter"]',
  )) {
    expect(input.form?.method).toBe('post');
  }
  cleanup();
  vi.clearAllMocks();
});

describe('/auth/employer/sign-up continuation', () => {
  it('starts Google and LinkedIn as an employer, not as a candidate', async () => {
    mocks.getOAuthAuthorizationUrl.mockResolvedValue({
      ok: false,
      message: 'OAuth unavailable in this test',
    });
    await renderRouted(
      <EmployerSignUpView
        boardName="Cavuno Jobs"
        signUpEmployerAction={mocks.signUpEmployer}
        getOAuthAuthorizationUrlAction={mocks.getOAuthAuthorizationUrl}
        invalidate={mocks.invalidate}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: m.authSignIn_continueWithGoogleLabel(),
      }),
    );
    await screen.findByRole('alert');
    fireEvent.click(
      screen.getByRole('button', {
        name: m.authSignIn_continueWithLinkedinLabel(),
      }),
    );

    for (const [index, provider] of ['google', 'linkedin'].entries()) {
      const call = mocks.getOAuthAuthorizationUrl.mock.calls[index]?.[0];
      expect(call.data.provider).toBe(provider);
      // Without this the handshake mints a candidate who can never reach the
      // employer dashboard.
      expect(call.data.role).toBe('employer');
      const returnTo = new URL(call.data.returnTo, 'https://board.example');
      expect(returnTo.pathname).toBe('/employers/dashboard');
      expect(returnTo.searchParams.get('cavuno_auth_intent')).toBe('sign_up');
      expect(returnTo.searchParams.get('cavuno_oauth_provider')).toBe(provider);
    }
  });

  it('sends successful employer signup to the verification gate for the dashboard', async () => {
    mocks.signUpEmployer.mockResolvedValue({ ok: true });
    mocks.invalidate.mockRejectedValue(new Error('refresh unavailable'));
    await renderRouted(
      <EmployerSignUpView
        boardName="Cavuno Jobs"
        signUpEmployerAction={mocks.signUpEmployer}
        getOAuthAuthorizationUrlAction={mocks.getOAuthAuthorizationUrl}
        invalidate={mocks.invalidate}
      />,
    );
    fireEvent.change(screen.getByLabelText(m.authEmployerSignUp_nameLabel()), {
      target: { value: 'Ada Employer' },
    });
    fireEvent.change(
      screen.getByLabelText(m.authEmployerSignUp_workEmailLabel()),
      {
        target: { value: 'ada@company.example' },
      },
    );
    fireEvent.change(
      screen.getByLabelText(m.authEmployerSignUp_passwordLabel()),
      {
        target: { value: 'correct-horse' },
      },
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: m.authEmployerSignUp_submitLabel(),
      }),
    );

    const action = await screen.findByRole('link', {
      name: m.authEmployerSignUp_goToDashboardLabel(),
    });
    expect(action.getAttribute('href')).toBe(
      buildVerifyEmailRedirectPath('/employers/dashboard', 'employer'),
    );
    const url = new URL(action.getAttribute('href')!, 'https://board.example');
    expect(url.pathname).toBe(localizePath('/auth/verify-email-required'));
    expect(url.searchParams.get('returnTo')).toBe(
      localizePath('/employers/dashboard'),
    );
    expect(url.searchParams.get('cavuno_auth')).toBe('sign_up');
    expect(url.searchParams.get('cavuno_auth_method')).toBe('password');
    // The emailed link keeps the platform's employer landing: no returnTo.
    expect(mocks.signUpEmployer.mock.calls[0]![0].data).not.toHaveProperty(
      'returnTo',
    );
  });

  it('returns an employer who came from Post a job there through the dashboard', async () => {
    mocks.signUpEmployer.mockResolvedValue({ ok: true });
    mocks.invalidate.mockResolvedValue(undefined);
    mocks.getOAuthAuthorizationUrl.mockResolvedValue({
      ok: false,
      message: 'OAuth unavailable in this test',
    });
    const post = localizePath('/post');
    // Every route lands on the dashboard first, carrying Post a job along:
    // the new employer has no company to post for until they create one.
    // The emailed and in-tab links are localized; the OAuth return path is
    // canonical and the router localizes it, so compare the route itself.
    const expectDashboardBackToPost = (href: string) => {
      const dashboard = new URL(href, 'https://board.example');
      expect(canonicalPathname(dashboard.pathname)).toBe(
        '/employers/dashboard',
      );
      expect(dashboard.searchParams.get('returnTo')).toBe(post);
    };
    await renderRouted(
      <EmployerSignUpView
        boardName="Cavuno Jobs"
        returnTo={post}
        signUpEmployerAction={mocks.signUpEmployer}
        getOAuthAuthorizationUrlAction={mocks.getOAuthAuthorizationUrl}
        invalidate={mocks.invalidate}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: m.authSignIn_continueWithGoogleLabel(),
      }),
    );
    await screen.findByRole('alert');
    expectDashboardBackToPost(
      mocks.getOAuthAuthorizationUrl.mock.calls[0]![0].data.returnTo,
    );

    fireEvent.change(screen.getByLabelText(m.authEmployerSignUp_nameLabel()), {
      target: { value: 'Ada Employer' },
    });
    fireEvent.change(
      screen.getByLabelText(m.authEmployerSignUp_workEmailLabel()),
      { target: { value: 'ada@company.example' } },
    );
    fireEvent.change(
      screen.getByLabelText(m.authEmployerSignUp_passwordLabel()),
      { target: { value: 'correct-horse' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: m.authEmployerSignUp_submitLabel() }),
    );

    const action = await screen.findByRole('link', {
      name: m.authEmployerSignUp_goToDashboardLabel(),
    });
    const gate = new URL(action.getAttribute('href')!, 'https://board.example');
    expect(gate.pathname).toBe(localizePath('/auth/verify-email-required'));
    expectDashboardBackToPost(gate.searchParams.get('returnTo')!);
    // The emailed verification link finishes at the same place.
    expectDashboardBackToPost(
      mocks.signUpEmployer.mock.calls[0]![0].data.returnTo,
    );
  });

  it('re-enters the verification gate for an existing unverified employer session', async () => {
    mocks.getSessionUser.mockResolvedValue({
      id: 'employer-1',
      role: 'employer',
      emailVerified: false,
    });
    mocks.getBoardContext.mockResolvedValue({
      name: 'Cavuno Jobs',
      features: { employers: true },
    });
    let result: unknown;
    try {
      await loadEmployerSignUp({
        getBoardContext: mocks.getBoardContext,
        sessionUserOrNull: mocks.getSessionUser,
      });
    } catch (error) {
      result = error;
    }

    expect(isRedirect(result)).toBe(true);
    if (!isRedirect(result)) return;
    expect(result.options.href).toBe(
      '/auth/verify-email-required?returnTo=%2Femployers%2Fdashboard',
    );
  });

  it('sends an existing verified employer session to the employer dashboard', async () => {
    mocks.getSessionUser.mockResolvedValue({
      id: 'employer-1',
      role: 'employer',
      emailVerified: true,
    });
    mocks.getBoardContext.mockResolvedValue({
      name: 'Cavuno Jobs',
      features: { employers: true },
    });
    let result: unknown;
    try {
      await loadEmployerSignUp({
        getBoardContext: mocks.getBoardContext,
        sessionUserOrNull: mocks.getSessionUser,
      });
    } catch (error) {
      result = error;
    }

    expect(isRedirect(result)).toBe(true);
    if (!isRedirect(result)) return;
    expect(result.options.href).toBe('/employers/dashboard');
  });
});
