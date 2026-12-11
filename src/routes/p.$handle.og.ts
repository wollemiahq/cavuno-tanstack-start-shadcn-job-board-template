/** 1200×630 public candidate profile share card rendered in the Cloudflare Worker via Takumi WASM. */
import { createFileRoute } from '@tanstack/react-router';

import { isRedactedTalentProfile } from '../board/talent-view-model';
import { getBoard } from '../lib/board';
import { rethrowBoardApiShed } from '../lib/board-api-shed.server';
import { readBoardContext } from '../lib/board-context-cache';
import { loadOgFont, ogFontStack } from '../lib/og-font';
import {
  ogNotFoundResponse,
  ogRetrieveFailureResponse,
  ogUnavailableResponse,
} from '../lib/og-http';
import { ogImageSrc } from '../lib/og-image';
import {
  OG_META_SEPARATOR,
  ogSubsetText,
  truncateOgTitle,
} from '../lib/og-text';
import { buildProfileOgHtml } from '../lib/profile-og';
import { readPublicOrigin } from '../lib/public-origin';

import { initialsOf } from '@/lib/initials';

export const Route = createFileRoute('/p/$handle/og')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        let profile;
        try {
          profile = await getBoard().talent.retrieve(params.handle);
        } catch (error) {
          rethrowBoardApiShed(error);
          return ogRetrieveFailureResponse(
            error instanceof Error ? error : new Error(String(error)),
          );
        }

        // Never render an OG card for redacted, anonymous, or opaque-only profiles.
        if (
          isRedactedTalentProfile(profile) ||
          !profile.displayName ||
          !profile.handle
        ) {
          return ogNotFoundResponse();
        }

        try {
          return await renderProfileOg(profile, profile.displayName);
        } catch (error) {
          rethrowBoardApiShed(error);
          console.error('[og] profile card render failed', error);
          return ogUnavailableResponse();
        }
      },
    },
  },
});

type Profile = Awaited<
  ReturnType<ReturnType<typeof getBoard>['talent']['retrieve']>
>;

async function renderProfileOg(
  profile: Profile,
  displayName: string,
): Promise<Response> {
  const avatarSrc = ogImageSrc(profile.avatarUrl);
  const [{ language, name: boardName }, origin] = await Promise.all([
    readBoardContext(),
    readPublicOrigin(),
  ]);
  const hostname = new URL(origin).hostname;
  const initials = initialsOf(displayName) ?? initialsOf(boardName) ?? '';
  const skillNames = profile.skills.slice(0, 4).map((skill) => skill.name);

  const text = ogSubsetText(
    [
      truncateOgTitle(displayName, 55),
      initials,
      profile.headline ? truncateOgTitle(profile.headline, 120) : '',
      profile.location,
      ...skillNames,
      boardName,
      hostname,
    ],
    [OG_META_SEPARATOR, '…'],
  );
  const [font, avatarUrl] = await Promise.all([
    loadOgFont(text, undefined, language),
    avatarSrc,
  ]);

  const html = buildProfileOgHtml({
    displayName,
    initials,
    headline: profile.headline,
    location: profile.location,
    skills: skillNames,
    boardName,
    hostname,
    avatarUrl,
    fontFamily: ogFontStack(font),
  });

  const { renderOgPng } = await import('../lib/og-render');
  return renderOgPng(html, font);
}
