/**
 * The candidate job-access paywall page component, colocated with the
 * `/account/access` route as a non-route module (leading `-`) so the route file
 * exports only `Route` and its loader factory, and stays cleanly code-split. Reads its route data via
 * `getRouteApi` (repo convention) rather than importing the route back.
 *
 * Return path: viewers arrive from a gated jobs listing via the "Unlock more
 * roles" teaser, which carries the originating path as `?returnTo=…`. It rides
 * the URL through the plan picker and the in-page embedded checkout, and it is
 * handed to Stripe as part of the return path too — so a redirect-based method
 * (3DS/SCA, iDEAL, Klarna), which navigates away and never fires `onComplete`,
 * still comes back carrying it. Once the grant is confirmed we send the buyer
 * back there — sanitized with `safeRedirectPath`. With no captured path the
 * entitled state is the fallback destination.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { Link, getRouteApi, useRouter } from '@tanstack/react-router';
import { Check, Clock, Lock, ShieldCheck, Sparkles } from 'lucide-react';

import { EmbeddedCheckout } from '../components/paywall/embedded-checkout';
import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import {
  getAccessGrant,
  getAccessCheckoutState,
  openBillingPortal,
  startCheckout,
} from '../server/paywall';
import { RETURN_PATH, accessReturnPath, safeReturnTo } from './-access-return';

import { offerBillingLabel } from '@/board/paywall-offer';
import { EmptyState } from '@/components/empty-state';
import { Page, PageContent, PageHeader } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { toastActionError } from '@/lib/action-toast';
import { fromStripeAmount } from '@/lib/stripe-currency';
import { cn } from '@/lib/utils';
import type {
  AccessCheckoutSession,
  AccessCheckoutSessionState,
  AccessGrant,
  PaywallOffer,
} from '@cavuno/board';

const routeApi = getRouteApi('/account_/access');

function formatPrice(amountCents: number, currency: string) {
  return new Intl.NumberFormat(getLocale(), {
    style: 'currency',
    currency: currency.toUpperCase(),
  }).format(fromStripeAmount(amountCents, currency));
}

/** A button-styled "Browse jobs" navigation link, shared by the entitled states. */
function BrowseJobsLink({
  variant = 'outline',
}: {
  variant?: 'default' | 'outline';
}) {
  return (
    <Link to="/" className={buttonVariants({ variant })}>
      {m.accountAccess_browseJobsLink()}
    </Link>
  );
}

/** One selectable plan tier. The board's default offer gets the "Popular" ring. */
function PlanCard({
  offer,
  busy,
  onChoose,
}: {
  offer: PaywallOffer & { benefits?: string[] };
  busy: string | null;
  onChoose: (offer: PaywallOffer) => void;
}) {
  const popular = offer.isDefault;
  const billing = offerBillingLabel(offer);
  return (
    <Card className={cn('flex flex-col', popular && 'ring-primary ring-2')}>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span className="truncate">{offer.label}</span>
          {popular ? <Badge>{m.accountAccess_popularBadge()}</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1">
        <p className="flex items-baseline gap-1.5">
          <span className="font-heading text-3xl font-semibold tracking-tight">
            {formatPrice(offer.amountCents, offer.currency)}
          </span>
          <span className="text-muted-foreground text-sm">{billing}</span>
        </p>
        {offer.benefits?.length ? (
          <ul className="mt-5 space-y-2 text-sm">
            {offer.benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2">
                <Check className="text-primary size-4 shrink-0" aria-hidden />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      <CardFooter>
        <Button
          className="w-full"
          variant={popular ? 'default' : 'outline'}
          onClick={() => onChoose(offer)}
          disabled={busy !== null}
        >
          {busy === offer.offerKey
            ? m.accountAccess_startingLabel()
            : m.accountAccess_chooseLabel()}
        </Button>
      </CardFooter>
    </Card>
  );
}

export function AccessPage() {
  const { grant, offers } = routeApi.useLoaderData();
  const { session_id, returnTo: returnToRaw, offerKey } = routeApi.useSearch();
  const router = useRouter();
  return (
    <AccessPageView
      grant={grant}
      offers={offers}
      sessionId={session_id}
      returnToRaw={returnToRaw}
      offerKey={offerKey}
      getAccessGrantAction={getAccessGrant}
      getCheckoutStateAction={getAccessCheckoutState}
      openBillingPortalAction={openBillingPortal}
      startCheckoutAction={startCheckout}
      invalidate={async () => {
        await router.invalidate();
      }}
      navigate={async (href) => {
        // Replace, so Back from the destination does not land on this page
        // and get bounced forward again by the same effect.
        await router.navigate({ href, replace: true });
      }}
      reportActionError={toastActionError}
    />
  );
}

export function AccessPageView({
  grant,
  offers,
  sessionId,
  returnToRaw,
  offerKey,
  getAccessGrantAction,
  getCheckoutStateAction,
  openBillingPortalAction,
  startCheckoutAction,
  invalidate,
  navigate,
  reportActionError,
}: {
  grant: AccessGrant;
  offers: (PaywallOffer & { benefits?: string[] })[];
  sessionId?: string;
  returnToRaw?: string;
  offerKey?: string;
  getAccessGrantAction: () => Promise<AccessGrant>;
  getCheckoutStateAction: (input: {
    data: { sessionId: string };
  }) => Promise<AccessCheckoutSessionState>;
  openBillingPortalAction: (input: {
    data: { returnPath: string };
  }) => Promise<{ url: string }>;
  startCheckoutAction: (input: {
    data: { offerKey: string; returnPath: string };
  }) => Promise<AccessCheckoutSession>;
  invalidate: () => Promise<void>;
  navigate: (href: string) => Promise<void>;
  reportActionError: () => void;
}) {
  // Where the buyer was browsing when they hit the paywall (sanitized). It
  // rides the URL from the "Unlock more roles" teaser through the whole flow.
  const returnTo = safeReturnTo(returnToRaw);
  // What Stripe brings the buyer back to — this page WITH the captured
  // destination, so a redirect-based method returns with it intact.
  const returnPath = accessReturnPath(returnTo);
  // A card link is a purchase selection, but only a current SDK offer may
  // become a checkout request. Unknown or retired keys leave the picker usable.
  const selectedOffer = offers.find((offer) => offer.offerKey === offerKey);

  const [kit, setKit] = useState<AccessCheckoutSession | null>(null);
  const [busy, setBusy] = useState<string | null>(() =>
    selectedOffer && !grant.hasAccess && !sessionId
      ? selectedOffer.offerKey
      : null,
  );
  const attemptedSelections = useRef(new Set<string>());
  const checkoutStarting = useRef(false);
  const [confirmed, setConfirmed] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  // Returning from Stripe with a session id means a checkout just completed —
  // poll the grant until the webhook has recorded it.
  const [polling, setPolling] = useState(false);
  const [checkoutId, setCheckoutId] = useState(sessionId);
  const [paymentState, setPaymentState] = useState<
    'checking' | 'processing' | 'failed' | 'incomplete' | null
  >(sessionId ? 'checking' : null);
  const [checkoutCheck, setCheckoutCheck] = useState(0);

  const hasAccess = grant.hasAccess || confirmed;
  useEffect(() => {
    if (!checkoutId || hasAccess) return;
    let cancelled = false;
    setPaymentState('checking');
    void getCheckoutStateAction({ data: { sessionId: checkoutId } })
      .then((state) => {
        if (cancelled) return;
        if (
          state.status === 'complete' &&
          state.paymentStatus !== 'processing' &&
          state.paymentStatus !== 'failed'
        ) {
          setPaymentState(null);
          setPolling(true);
        } else {
          setPolling(false);
          setPaymentState(
            state.paymentStatus === 'processing'
              ? 'processing'
              : state.paymentStatus === 'failed'
                ? 'failed'
                : 'incomplete',
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPaymentState('incomplete');
          reportActionError();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    checkoutId,
    checkoutCheck,
    getCheckoutStateAction,
    hasAccess,
    reportActionError,
  ]);

  // A grant that just landed (confirmed in-page, or returned from Stripe with a
  // session id) with a captured return path means we bounce the buyer back to
  // where they were rather than parking them on this page.
  const redirecting =
    returnTo !== null && hasAccess && (confirmed || Boolean(sessionId));

  useEffect(() => {
    if (!redirecting || returnTo === null) return;
    void navigate(returnTo).catch(() => reportActionError());
  }, [navigate, redirecting, reportActionError, returnTo]);

  useEffect(() => {
    if (!polling || hasAccess) return;
    let stop = false;
    let attempts = 0;
    // Track the LATEST scheduled timer so cleanup cancels the recursive one,
    // not just the first — otherwise a queued tick fires after unmount.
    let timerId: number;
    const tick = async () => {
      attempts += 1;
      let next;
      try {
        next = await getAccessGrantAction();
      } catch {
        if (stop) return;
        setPolling(false);
        setExhausted(true);
        reportActionError();
        return;
      }
      if (stop) return;
      if (next.hasAccess) {
        setConfirmed(true);
        setPolling(false);
        void invalidate().catch(() => reportActionError());
      } else if (attempts < 30) {
        timerId = window.setTimeout(tick, 2000);
      } else {
        setPolling(false);
        setExhausted(true);
      }
    };
    timerId = window.setTimeout(tick, 2000);
    return () => {
      stop = true;
      window.clearTimeout(timerId);
    };
  }, [getAccessGrantAction, hasAccess, invalidate, polling, reportActionError]);

  // A stable reference so mounting the embedded checkout doesn't re-run its
  // effect (and destroy/remount the live Stripe iframe) on every render.
  const handleCheckoutComplete = useCallback(() => {
    setCheckoutId(kit?.sessionId);
    setKit(null);
    setPaymentState('checking');
  }, [kit?.sessionId]);

  const buy = useCallback(
    async (offer: PaywallOffer) => {
      if (checkoutStarting.current) return;
      checkoutStarting.current = true;
      setBusy(offer.offerKey);
      try {
        const mountKit = await startCheckoutAction({
          data: { offerKey: offer.offerKey, returnPath },
        });
        setKit(mountKit);
      } catch {
        reportActionError();
      } finally {
        checkoutStarting.current = false;
        setBusy(null);
      }
    },
    [reportActionError, returnPath, startCheckoutAction],
  );

  useEffect(() => {
    if (
      !selectedOffer ||
      hasAccess ||
      sessionId ||
      polling ||
      exhausted ||
      kit ||
      checkoutStarting.current ||
      attemptedSelections.current.has(selectedOffer.offerKey)
    )
      return;
    // Record before starting the mutation: effect replay, loader invalidation,
    // new callback identities and a failed session must never start it again.
    attemptedSelections.current.add(selectedOffer.offerKey);
    void buy(selectedOffer);
  }, [busy, buy, exhausted, hasAccess, kit, polling, selectedOffer, sessionId]);

  async function manage() {
    setBusy('portal');
    try {
      const { url } = await openBillingPortalAction({
        // The portal return carries no session id, so nothing on this page
        // would consume a nested destination — keep it bare.
        data: { returnPath: RETURN_PATH },
      });
      window.location.href = url;
    } catch {
      reportActionError();
    } finally {
      setBusy(null);
    }
  }

  // Returning the buyer to where they left off — a brief bridge while the
  // client navigation runs, so the entitled state never flashes first.
  if (redirecting) {
    return (
      <Page width="content">
        <PageContent header={<PageHeader title={m.accountAccess_title()} />}>
          <Empty className="min-h-80 border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Spinner className="size-5" />
              </EmptyMedia>
              <EmptyTitle>{m.accountAccess_redirectingText()}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </PageContent>
      </Page>
    );
  }

  // Entitled: recurring grants get the billing portal, lifetime grants a note.
  if (hasAccess) {
    const isRecurring = grant.offerType === 'recurring';
    const isLifetime = grant.offerType === 'lifetime';
    return (
      <Page width="content">
        <PageContent
          header={
            <PageHeader
              title={m.accountAccess_title()}
              actions={
                <Badge variant={isLifetime ? 'secondary' : 'default'}>
                  {isLifetime
                    ? m.accountAccess_lifetimeBadge()
                    : m.accountAccess_activeBadge()}
                </Badge>
              }
            />
          }
        >
          <Card>
            <CardContent className="flex flex-col items-start gap-4">
              <span className="bg-muted text-foreground flex size-11 shrink-0 items-center justify-center rounded-2xl">
                {isLifetime ? (
                  <Sparkles className="size-5" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="size-5" aria-hidden="true" />
                )}
              </span>
              <div className="space-y-1.5">
                <p className="font-heading text-lg font-medium tracking-tight">
                  {isLifetime
                    ? m.accountAccess_lifetimeBody()
                    : m.accountAccess_activeBody()}
                </p>
                {isRecurring ? (
                  <p className="text-muted-foreground text-sm">
                    {m.accountAccess_manageSubscriptionBody()}
                  </p>
                ) : null}
              </div>
            </CardContent>
            <CardFooter className="flex-wrap gap-3">
              {isRecurring ? (
                <Button onClick={manage} disabled={busy === 'portal'}>
                  {busy === 'portal'
                    ? m.accountAccess_openingLabel()
                    : m.accountAccess_manageSubscriptionLabel()}
                </Button>
              ) : null}
              <BrowseJobsLink variant={isRecurring ? 'outline' : 'default'} />
            </CardFooter>
          </Card>
        </PageContent>
      </Page>
    );
  }

  // Checkout: the embedded Stripe form runs at the full page width. It centres
  // its own column and needs room for the two-column layout, so it is not
  // wrapped in an inner max-width card (see file header).
  if (kit) {
    return (
      <Page width="wide">
        <PageContent
          header={
            <PageHeader
              title={m.accountAccess_completePurchaseTitle()}
              description={m.accountAccess_completePurchaseSubtitle()}
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setKit(null)}
                >
                  {m.accountAccess_backToPlansLabel()}
                </Button>
              }
            />
          }
        >
          <EmbeddedCheckout kit={kit} onComplete={handleCheckoutComplete} />
        </PageContent>
      </Page>
    );
  }

  // A chosen card starts checkout directly, without flashing the plan picker.
  if (busy !== null && selectedOffer?.offerKey === busy) {
    return (
      <Page width="content">
        <PageContent header={<PageHeader title={m.accountAccess_title()} />}>
          <Empty className="min-h-80 border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Spinner className="size-5" />
              </EmptyMedia>
              <EmptyTitle>{m.accountAccess_startingLabel()}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </PageContent>
      </Page>
    );
  }

  // Confirming: waiting on the webhook after Stripe returns the buyer.
  if (polling || paymentState === 'checking') {
    return (
      <Page width="content">
        <PageContent header={<PageHeader title={m.accountAccess_title()} />}>
          <Empty className="min-h-80 border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Spinner className="size-5" />
              </EmptyMedia>
              <EmptyTitle>{m.accountAccess_confirmingText()}</EmptyTitle>
              <EmptyDescription>
                {m.accountAccess_confirmingSubtitle()}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </PageContent>
      </Page>
    );
  }

  if (
    paymentState === 'processing' ||
    paymentState === 'failed' ||
    paymentState === 'incomplete'
  ) {
    const processing = paymentState === 'processing';
    return (
      <Page width="content">
        <PageContent>
          <EmptyState
            icon={<Clock aria-hidden="true" />}
            title={m.accountAccess_title()}
            description={
              processing
                ? m.checkout_processingText()
                : paymentState === 'failed'
                  ? m.checkout_failedText()
                  : m.checkout_incompleteText()
            }
            action={
              <Button
                onClick={() => {
                  if (processing) setCheckoutCheck((value) => value + 1);
                  else {
                    setCheckoutId(undefined);
                    setPaymentState(null);
                    setExhausted(false);
                  }
                }}
              >
                {processing
                  ? m.appError_retryAction()
                  : m.accountAccess_backToPlansLabel()}
              </Button>
            }
          />
        </PageContent>
      </Page>
    );
  }

  // Paid checkout, but the authoritative access grant has not arrived yet.
  if (exhausted) {
    return (
      <Page width="content">
        <PageContent>
          <EmptyState
            icon={<Clock aria-hidden="true" />}
            title={m.checkout_pendingTitle()}
            description={m.checkout_pendingText()}
            action={
              <Button
                onClick={async () => {
                  try {
                    await invalidate();
                  } catch {
                    reportActionError();
                  }
                }}
              >
                {m.accountAccess_refreshLabel()}
              </Button>
            }
          />
        </PageContent>
      </Page>
    );
  }

  // Paywall off / no tiers configured.
  if (offers.length === 0) {
    return (
      <Page width="content">
        <PageContent>
          <EmptyState
            icon={<Lock aria-hidden="true" />}
            title={m.accountAccess_noOffersTitle()}
            description={m.accountAccess_noOffersText()}
            action={<BrowseJobsLink />}
          />
        </PageContent>
      </Page>
    );
  }

  // Plan picker.
  return (
    <Page width="content">
      <PageContent
        header={
          <PageHeader
            title={m.accountAccess_unlockTitle()}
            description={m.accountAccess_unlockSubtitle()}
          />
        }
      >
        <div
          className={cn(
            'grid gap-4',
            offers.length > 1 ? 'sm:grid-cols-2' : 'mx-auto w-full max-w-sm',
          )}
        >
          {offers.map((offer) => (
            <PlanCard
              key={offer.offerKey}
              offer={offer}
              busy={busy}
              onChoose={buy}
            />
          ))}
        </div>
      </PageContent>
    </Page>
  );
}
