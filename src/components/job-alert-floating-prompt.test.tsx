// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JobAlertFloatingPromptView } from './job-alert-floating-prompt-view';

import { m } from '@/paraglide/messages';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function renderPrompt() {
  render(
    <JobAlertFloatingPromptView
      defaults={{ filters: {}, context: { source: 'jobs_list' } }}
      language="en"
      subscribe={vi.fn()}
    />,
  );
}

describe('JobAlertFloatingPrompt', () => {
  it('stays hidden on initial paint until user scroll or interaction', async () => {
    renderPrompt();

    expect(
      screen.queryByRole('heading', {
        name: m.jobAlertFloatingPrompt_defaultTitle(),
      }),
    ).not.toBeInTheDocument();

    fireEvent.scroll(window);

    await screen.findByRole('heading', {
      name: m.jobAlertFloatingPrompt_defaultTitle(),
    });
    expect(
      screen.getByRole('textbox', { name: m.alerts_emailAriaLabel() }),
    ).toHaveAttribute('type', 'email');
  });

  it('stays suppressed after dismissal even when the user interacts', () => {
    localStorage.setItem(
      'cavuno:job-alert-prompt-dismissed-until',
      String(Date.now() + 60_000),
    );
    renderPrompt();

    fireEvent.pointerDown(window);

    expect(
      screen.queryByRole('heading', {
        name: m.jobAlertFloatingPrompt_defaultTitle(),
      }),
    ).not.toBeInTheDocument();
  });

  it('shows and dismisses the prompt when the browser has no localStorage', async () => {
    // Android WebViews without DOM storage expose `localStorage` as null.
    vi.stubGlobal('localStorage', null);
    renderPrompt();

    fireEvent.scroll(window);

    await screen.findByRole('heading', {
      name: m.jobAlertFloatingPrompt_defaultTitle(),
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: m.jobAlertFloatingPrompt_dismissAriaLabel(),
      }),
    );
    expect(
      screen.queryByRole('heading', {
        name: m.jobAlertFloatingPrompt_defaultTitle(),
      }),
    ).not.toBeInTheDocument();
  });
});
