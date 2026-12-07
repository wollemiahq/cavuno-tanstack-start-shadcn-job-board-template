/**
 * `/employers/client-requests/confirm?token=…&answer=confirm|decline`: a
 * recruitment agency asked to post jobs for a company and named someone
 * there as its contact. The board's email carries one link per answer;
 * holding the link is the proof, so no sign-in is needed. The page sends the
 * answer from the browser once it loads, so a mail scanner that only fetches
 * the link answers nothing. A link without an answer shows both buttons.
 * Once answered, the page offers them an employer account for their own
 * company.
 */
import { useEffect, useRef, useState } from 'react';

import { Link } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { answerClientRequest, previewClientRequest } from '../server/employers';
import { getSeoBase } from '../server/queries';

import { AuthCard } from '@/components/auth-form';
import { Button, buttonVariants } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { boardErrorMessage } from '@/lib/board-error-message';
import { textLinkClass } from '@/lib/text-link';
import type { ClientRequestPreview } from '@cavuno/board';

export type ClientRequestAnswer = 'confirm' | 'decline';

/** The answer an email link carries in `?answer=`, if it is one. */
export function parseClientRequestAnswer(
  value: string | undefined,
): ClientRequestAnswer | undefined {
  return value === 'confirm' || value === 'decline' ? value : undefined;
}

export async function loadClientRequestConfirm(deps: {
  token: string;
  answer?: ClientRequestAnswer;
}) {
  const [seo, request] = await Promise.all([
    getSeoBase(),
    deps.token
      ? previewClientRequest({ data: { token: deps.token } })
      : Promise.resolve(null),
  ]);
  return { seo, token: deps.token, answer: deps.answer, request };
}

export type ClientRequestConfirmActions = {
  answer: (
    ...args: Parameters<typeof answerClientRequest>
  ) => ReturnType<typeof answerClientRequest>;
};

export function ClientRequestConfirmView({
  token,
  initialAnswer,
  initialRequest,
  boardName,
  actions = { answer: answerClientRequest },
}: {
  token: string;
  /** The answer the email link carries, sent once the page loads. */
  initialAnswer?: ClientRequestAnswer;
  initialRequest: ClientRequestPreview | null;
  boardName: string;
  actions?: ClientRequestConfirmActions;
}) {
  const [request, setRequest] = useState(initialRequest);
  const autoAnswer =
    initialRequest?.status === 'pending' ? initialAnswer : undefined;
  const [submitting, setSubmitting] = useState<ClientRequestAnswer | null>(
    autoAnswer ?? null,
  );
  const [error, setError] = useState('');
  const answeredFromLink = useRef(false);

  useEffect(() => {
    if (!autoAnswer || answeredFromLink.current) return;
    answeredFromLink.current = true;
    void answer(autoAnswer);
    // Once per page: the link's answer is sent a single time.
  }, []);

  if (!request) {
    return (
      <AuthCard
        title={m.clientRequestConfirm_invalidTitle()}
        supportingText={m.clientRequestConfirm_invalidBody()}
      >
        <Link
          to="/"
          className={buttonVariants({ variant: 'secondary', size: 'lg' })}
        >
          {m.clientRequestConfirm_homeAction({ board: boardName })}
        </Link>
      </AuthCard>
    );
  }

  const names = {
    agency: request.agency.name,
    client: request.client.name,
    board: boardName,
  };

  async function answer(choice: ClientRequestAnswer) {
    setError('');
    setSubmitting(choice);
    try {
      const result = await actions.answer({ data: { token, answer: choice } });
      if (!result.ok) {
        setError(boardErrorMessage(result));
        return;
      }
      setRequest(result.data);
    } catch {
      setError(m.employerCompany_genericError());
    } finally {
      setSubmitting(null);
    }
  }

  if (request.status === 'pending' && autoAnswer && submitting) {
    return (
      <AuthCard title={m.clientRequestConfirm_answeringTitle()}>
        <div className="flex justify-center">
          <Spinner />
        </div>
      </AuthCard>
    );
  }

  if (request.status === 'pending') {
    return (
      <AuthCard
        title={m.clientRequestConfirm_pendingTitle(names)}
        supportingText={
          request.requesterName
            ? m.clientRequestConfirm_pendingBodyWithRequester({
                ...names,
                requester: request.requesterName,
                email: request.contactEmail,
              })
            : m.clientRequestConfirm_pendingBody({
                ...names,
                email: request.contactEmail,
              })
        }
      >
        <div className="space-y-4">
          {error ? <FieldError>{error}</FieldError> : null}
          <div className="flex flex-col gap-2">
            <Button
              disabled={submitting !== null}
              onClick={() => void answer('confirm')}
            >
              {submitting === 'confirm' ? (
                <Spinner data-icon="inline-start" />
              ) : null}
              {m.clientRequestConfirm_confirmAction(names)}
            </Button>
            <Button
              variant="outline"
              disabled={submitting !== null}
              onClick={() => void answer('decline')}
            >
              {submitting === 'decline' ? (
                <Spinner data-icon="inline-start" />
              ) : null}
              {m.clientRequestConfirm_declineAction(names)}
            </Button>
          </div>
          <p className="text-muted-foreground text-center text-xs">
            {m.clientRequestConfirm_unsureHint({ board: boardName })}
          </p>
        </div>
      </AuthCard>
    );
  }

  const approved = request.status === 'approved';
  const title = request.answered
    ? approved
      ? m.clientRequestConfirm_approvedTitle(names)
      : m.clientRequestConfirm_declinedTitle(names)
    : m.clientRequestConfirm_alreadyDecidedTitle();
  const body = request.answered
    ? undefined
    : approved
      ? m.clientRequestConfirm_approvedByBoardBody(names)
      : m.clientRequestConfirm_closedBody(names);
  return (
    <AuthCard title={title} supportingText={body}>
      <p className="text-muted-foreground border-t pt-4 text-center text-sm">
        {m.clientRequestConfirm_joinPrompt()}{' '}
        <Link to="/employers" className={textLinkClass}>
          {m.clientRequestConfirm_joinAction(names)}
        </Link>
      </p>
    </AuthCard>
  );
}
