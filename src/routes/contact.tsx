import { useState } from 'react';

import { createFileRoute, notFound } from '@tanstack/react-router';

import { ContactForm } from '../components/contact-form';
import { PageLayout } from '../components/layout/page-layout';
import { m } from '../paraglide/messages';
import { getContact } from '../server/contact';

import { selfUrl } from '@/lib/self-url';

export const Route = createFileRoute('/contact')({
  staticData: { ownsMain: true },
  loader: async () => {
    const contact = await getContact();
    if (!contact.enabled) throw notFound();
    return contact;
  },
  head: ({ loaderData }) => {
    const title = loaderData
      ? `${m.contact_title()} | ${loaderData.boardName}`
      : m.contact_title();
    const description = m.contact_description();
    const canonical = loaderData?.origin
      ? selfUrl(loaderData.origin, '/contact')
      : null;
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        ...(canonical ? [{ property: 'og:url', content: canonical }] : []),
      ],
      links: canonical ? [{ rel: 'canonical', href: canonical }] : [],
    };
  },
  component: ContactPage,
});

function ContactPage() {
  const { boardName } = Route.useLoaderData();
  const [sent, setSent] = useState(false);
  return (
    <PageLayout>
      <div className="mx-auto w-full max-w-2xl py-10 md:py-16">
        <div className="mb-8">
          <h1 className="text-foreground text-3xl font-semibold tracking-tight md:text-4xl">
            {m.contact_title()}
          </h1>
          {!sent ? (
            <p className="text-muted-foreground mt-3 text-lg">
              {m.contact_intro({ boardName })}
            </p>
          ) : null}
        </div>
        <ContactForm onSent={() => setSent(true)} />
      </div>
    </PageLayout>
  );
}
