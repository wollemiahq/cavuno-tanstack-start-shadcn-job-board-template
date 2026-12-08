// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ClientRequestConfirmView } from './-employers.client-requests.confirm';

import { m } from '@/paraglide/messages';
import { renderRouted } from '@/test/render-routed';
import type { ClientRequestPreview } from '@cavuno/board';

afterEach(cleanup);

const pending: ClientRequestPreview = {
  object: 'client_request_preview',
  status: 'pending',
  answered: false,
  contactEmail: 'jo@acmehealth.org',
  agency: { name: 'Beacon Search', website: 'https://beaconsearch.test' },
  client: { name: 'Acme Health', slug: 'acme-health' },
  requesterName: 'Tony Rivera',
};
const names = {
  agency: 'Beacon Search',
  client: 'Acme Health',
  board: 'Care Jobs',
};

describe('ClientRequestConfirmView', () => {
  it('lets the contact confirm, then offers them their own employer account', async () => {
    const answer = vi.fn().mockResolvedValue({
      ok: true,
      data: { ...pending, status: 'approved', answered: true },
    });
    await renderRouted(
      <ClientRequestConfirmView
        token="raw-token"
        initialRequest={pending}
        boardName="Care Jobs"
        actions={{ answer }}
      />,
    );
    expect(
      screen.getByText(m.clientRequestConfirm_pendingTitle(names)),
    ).toBeInTheDocument();
    // The contact knows the person, not always the agency's brand.
    expect(
      screen.getByText(
        m.clientRequestConfirm_pendingBodyWithRequester({
          ...names,
          requester: 'Tony Rivera',
          email: pending.contactEmail,
        }),
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: m.clientRequestConfirm_confirmAction(names),
      }),
    );

    expect(
      await screen.findByText(m.clientRequestConfirm_approvedTitle(names)),
    ).toBeInTheDocument();
    expect(answer).toHaveBeenCalledWith({
      data: { token: 'raw-token', answer: 'confirm' },
    });
    expect(
      screen.getByRole('link', {
        name: m.clientRequestConfirm_joinAction(names),
      }),
    ).toBeInTheDocument();
  });

  it('sends the answer the email link carries once, without a click', async () => {
    const answer = vi.fn().mockResolvedValue({
      ok: true,
      data: { ...pending, status: 'rejected', answered: true },
    });
    await renderRouted(
      <ClientRequestConfirmView
        token="raw-token"
        initialAnswer="decline"
        initialRequest={pending}
        boardName="Care Jobs"
        actions={{ answer }}
      />,
    );
    expect(
      await screen.findByText(m.clientRequestConfirm_declinedTitle(names)),
    ).toBeInTheDocument();
    expect(answer).toHaveBeenCalledTimes(1);
    expect(answer).toHaveBeenCalledWith({
      data: { token: 'raw-token', answer: 'decline' },
    });
    // The decision was made from the email, so no buttons are offered.
    expect(
      screen.queryByRole('button', {
        name: m.clientRequestConfirm_confirmAction(names),
      }),
    ).toBeNull();
  });

  it('ignores the link answer once the request is decided', async () => {
    const answer = vi.fn();
    await renderRouted(
      <ClientRequestConfirmView
        token="raw-token"
        initialAnswer="confirm"
        initialRequest={{ ...pending, status: 'rejected', answered: false }}
        boardName="Care Jobs"
        actions={{ answer }}
      />,
    );
    expect(
      screen.getByText(m.clientRequestConfirm_alreadyDecidedTitle()),
    ).toBeInTheDocument();
    expect(answer).not.toHaveBeenCalled();
  });

  it('explains a link that matches no request', async () => {
    await renderRouted(
      <ClientRequestConfirmView
        token="unknown"
        initialRequest={null}
        boardName="Care Jobs"
        actions={{ answer: vi.fn() }}
      />,
    );
    expect(
      screen.getByText(m.clientRequestConfirm_invalidTitle()),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: m.clientRequestConfirm_confirmAction(names),
      }),
    ).toBeNull();
  });
});
