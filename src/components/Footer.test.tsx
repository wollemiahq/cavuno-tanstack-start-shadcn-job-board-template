// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { m } from '../paraglide/messages';
import Footer, { type BoardContextFooter } from './Footer';

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    preload: _preload,
    children,
    ...props
  }: React.PropsWithChildren<{
    to: string;
    preload?: boolean | string;
    className?: string;
  }>) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/language-switcher', () => ({
  LanguageSwitcher: () => null,
}));

afterEach(cleanup);

const contact: BoardContextFooter = {
  contactEmail: null,
  websiteUrl: null,
  xUrl: null,
  facebookUrl: null,
  linkedinUrl: null,
  instagramUrl: null,
  tiktokUrl: null,
  youtubeUrl: null,
};

function renderFooter(
  footer: BoardContextFooter,
  membership: Partial<
    Pick<
      React.ComponentProps<typeof Footer>,
      | 'hasMembershipPage'
      | 'viewerRole'
      | 'impressumAvailable'
      | 'hasTipPage'
      | 'mcpServerAvailable'
      | 'features'
    >
  > = {},
) {
  return render(
    <Footer
      boardName="Example Jobs"
      logoUrl={null}
      language="en"
      showCavunoBranding={false}
      primaryDomain={null}
      slug="example-jobs"
      features={{
        blog: false,
        talentDirectory: 'off',
        publicJobSubmission: false,
      }}
      footer={footer}
      contactEnabled={false}
      impressumAvailable={false}
      talentDirectoryVisibility="off"
      hasEmployerOfferPage={false}
      {...membership}
    />,
  );
}

describe('Footer social links', () => {
  it('links to a configured Instagram profile', () => {
    renderFooter({
      ...contact,
      instagramUrl: 'https://www.instagram.com/example.jobs/',
    });

    expect(screen.getByRole('link', { name: 'Instagram' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/example.jobs/',
    );
  });

  it('links TikTok and YouTube after the other networks', () => {
    renderFooter({
      ...contact,
      xUrl: 'https://x.com/examplejobs',
      tiktokUrl: 'https://www.tiktok.com/@examplejobs',
      youtubeUrl: 'https://www.youtube.com/@examplejobs',
    });

    expect(screen.getByRole('link', { name: 'TikTok' })).toHaveAttribute(
      'href',
      'https://www.tiktok.com/@examplejobs',
    );
    expect(screen.getByRole('link', { name: 'YouTube' })).toHaveAttribute(
      'href',
      'https://www.youtube.com/@examplejobs',
    );
    expect(
      screen
        .getAllByRole('link', { name: /^(X|TikTok|YouTube)$/ })
        .map((link) => link.getAttribute('aria-label')),
    ).toEqual(['X', 'TikTok', 'YouTube']);
  });

  it('omits Instagram when the board has no profile configured', () => {
    renderFooter(contact);

    expect(screen.queryByRole('link', { name: 'Instagram' })).toBeNull();
  });
});

describe('Footer Memberships link', () => {
  it.each([
    ['a signed-out visitor', null],
    ['an employer', 'employer' as const],
  ])('links %s to memberships', (_viewer, viewerRole) => {
    renderFooter(contact, { hasMembershipPage: true, viewerRole });

    expect(
      screen.getByRole('link', { name: m.nav_memberships() }),
    ).toHaveAttribute('href', '/memberships');
  });

  it('hides memberships from a signed-in job seeker', () => {
    renderFooter(contact, { hasMembershipPage: true, viewerRole: 'candidate' });

    expect(
      screen.queryByRole('link', { name: m.nav_memberships() }),
    ).toBeNull();
  });
});

describe('Footer Impressum link', () => {
  const impressumLinks = () =>
    screen
      .queryAllByRole('link')
      .filter((link) => link.getAttribute('href') === '/impressum');

  it('links /impressum when it is published', () => {
    renderFooter(contact, { impressumAvailable: true });

    expect(impressumLinks()).toHaveLength(1);
  });

  it('omits /impressum when it is not published', () => {
    renderFooter(contact);

    expect(impressumLinks()).toHaveLength(0);
  });

  it('ends the About column with the tip page while the tip jar is on', () => {
    renderFooter(contact, { hasTipPage: true });

    const about = screen
      .getByRole('heading', { name: m.footer_aboutHeading() })
      .closest('div');
    const links = about?.querySelectorAll('a') ?? [];
    const last = links[links.length - 1];
    expect(last).toHaveTextContent(m.footer_tipLabel());
    expect(last).toHaveAttribute('href', '/tip');
  });

  it('hides the tip page link while the tip jar is off', () => {
    renderFooter(contact);

    expect(
      screen.queryByRole('link', { name: m.footer_tipLabel() }),
    ).not.toBeInTheDocument();
  });
});

describe('Footer help center link', () => {
  const features = {
    blog: false,
    talentDirectory: 'off',
    publicJobSubmission: false,
  } as const;

  it('links the help center in the About column while the board has one', () => {
    renderFooter(contact, { features: { ...features, helpCenter: true } });

    const about = screen
      .getByRole('heading', { name: m.footer_aboutHeading() })
      .closest('div');
    const link = screen.getByRole('link', { name: m.footer_helpLabel() });
    expect(about).toContainElement(link);
    expect(link).toHaveAttribute('href', '/help');
  });

  it('hides the link on a board without a published help article', () => {
    renderFooter(contact, { features: { ...features, helpCenter: false } });
    expect(
      screen.queryByRole('link', { name: m.footer_helpLabel() }),
    ).not.toBeInTheDocument();
  });

  it('hides the link when the board context has no help center flag', () => {
    renderFooter(contact);
    expect(
      screen.queryByRole('link', { name: m.footer_helpLabel() }),
    ).not.toBeInTheDocument();
  });
});

describe('Footer MCP link', () => {
  it('links the setup page after Sitemap while the board serves its MCP server', () => {
    renderFooter(contact, { mcpServerAvailable: true });

    const resources = screen
      .getByRole('heading', { name: m.footer_resourcesHeading() })
      .closest('div');
    const links = [...(resources?.querySelectorAll('a') ?? [])];
    const last = links[links.length - 1];
    expect(last).toHaveTextContent(m.footer_mcpLabel());
    expect(last).toHaveAttribute('href', '/mcp/docs');
    expect(links[links.length - 2]).toHaveTextContent(m.footer_sitemapLabel());
  });

  it('hides the link while the board does not serve one', () => {
    renderFooter(contact);

    expect(
      screen.queryByRole('link', { name: m.footer_mcpLabel() }),
    ).not.toBeInTheDocument();
  });
});
