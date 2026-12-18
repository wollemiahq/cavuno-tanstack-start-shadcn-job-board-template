'use client';

import { Link } from '@tanstack/react-router';
import { CookieIcon } from 'lucide-react';

import { m } from '../paraglide/messages';

import { FloatingStackItem } from '@/components/floating-stack';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { footerCopy } from '@/copy-groups/footer';
import {
  COOKIE_CONSENT_BANNER_ATTRIBUTE,
  type CookieBannerCopy,
} from '@/lib/cookie-consent';
import { chromeCookieConsent } from '@/lib/site-chrome';

/** The banner text as shown: operator wording, else the message catalog. */
function cookieBannerCopy(): CookieBannerCopy {
  // Operator wording baked at migration wins over the catalog; the gate itself
  // (`analytics.cookieConsentRequired`) still comes from the board API.
  const copy = chromeCookieConsent();
  return {
    title: copy.title ?? m.cookieConsent_title(),
    description: copy.description ?? m.cookieConsent_description(),
    acceptLabel: copy.acceptLabel ?? m.cookieConsent_acceptLabel(),
    denyLabel: copy.denyLabel ?? m.cookieConsent_denyLabel(),
  };
}

export function CookieConsentBannerCard({
  accept,
  deny,
}: {
  accept: () => void;
  deny: () => void;
}) {
  const copy = cookieBannerCopy();
  return (
    <FloatingStackItem order={10} className="w-80 max-w-[calc(100vw-2rem)]">
      <section
        aria-label={m.cookieConsent_regionAriaLabel()}
        data-test="cookie-consent-banner"
        {...{ [COOKIE_CONSENT_BANNER_ATTRIBUTE]: '' }}
      >
        <Card className="shadow-lg">
          <CardHeader>
            <CardTitle>
              <h2 className="text-foreground flex items-center gap-2 text-base font-semibold">
                <CookieIcon
                  className="text-primary size-4"
                  aria-hidden="true"
                />
                {copy.title}
              </h2>
            </CardTitle>
            <CardDescription>
              {copy.description}{' '}
              <Link
                to="/cookie-policy"
                className="text-foreground underline underline-offset-4"
              >
                {footerCopy().cookiePolicyLabel}
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2">
              <Button type="button" className="flex-1" onClick={accept}>
                {copy.acceptLabel}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={deny}
              >
                {copy.denyLabel}
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>
    </FloatingStackItem>
  );
}
