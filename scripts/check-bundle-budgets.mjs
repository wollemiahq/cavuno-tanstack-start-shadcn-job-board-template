/**
 * Route-aware client bundle regression gate.
 *
 * TanStack Start's manifest separates the always-loaded root shell from each
 * route's lazy preloads. Budget those graphs independently: a heavy editor or
 * chart is acceptable on the route that owns it, but it must not silently move
 * into the shared shell. Gzip is the transfer proxy; raw size also limits parse
 * and compile work.
 *
 * Run after `pnpm run build`:
 *   node scripts/check-bundle-budgets.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = process.cwd();
const clientRoot = resolve(root, 'dist/client');
const serverAssets = resolve(root, 'dist/server/assets');

// Reduced production baseline plus modest regression headroom. These are not
// arbitrary asset caps: gated root features are charged to the routes that
// actually load them, so moving code out of the shell can legitimately make a
// route increment larger while reducing that route's total first load. Never
// raise a budget merely to make CI green.
const BUDGETS = {
  // Rebaselined 2026-09-04, after three consecutive reactive raises: 222_000
  // was itself "measured + small headroom", #125 lifted it to 224_000 because
  // @cavuno/board 4.21.1 added one error code (222_000 → 222_042), and three
  // open PRs failed on the 24 bytes left before that. Each raise was just
  // enough, so the next small change broke the gate again — and the message
  // ("shared shell gzip is 216.8 KiB; budget 216.8 KiB", both sides rounded to
  // the same figure) named nothing, so every author suspected their own diff.
  //
  // Nothing is misplaced, which is why this is a rebaseline and not a cleanup:
  // attributing the shell by emitted bytes gives 33% react-dom, ~12% TanStack
  // router and start, and the rest spread over ~550 of our own modules, none
  // above 9.3 KiB. There is no import to lift out.
  //
  // 4 KiB (~1.8%) over the measurement rather than the ~2 KiB #125 left:
  // enough that a dependency bump or an ordinary change does not trip the
  // gate, tight enough to still catch a stray heavy import.
  // Advertising adds ~1.7 KiB gzip (223.0 KiB including live anchor clearance). Keep initialization
  // eager to avoid another request before ads can start; the operator accepted
  // this measured feature cost. Other budgets remain unchanged.
  // @cavuno/board 4.27.0 (form layouts, collection and profile-field types)
  // took the shell to 223.9 KiB gzip; main with only the SDK bump was already
  // over 229_000. The operator accepted this cost, and the budget is
  // rebaselined to the measurement plus the same ~4 KiB headroom as above so
  // the next small change does not trip it again.
  // The CVE-2026-102989 TanStack Start security release (server-function
  // response validation) took the shell from 227.4 to 228.1 KiB gzip; main
  // had 0.1 KiB left. The fix is not optional, so the budget is rebaselined
  // to the measurement plus the same ~4 KiB headroom.
  // The 2026-10 dependency refresh, accepted by the operator because these
  // upgrades are needed anyway: React 19.3 adds 8.7 KiB gzip, and Vite+ 1.0's
  // bundler splits the shell into 88 chunks instead of 43 (+3.9 KiB gzip for
  // the same raw bytes). Measured 726.8 KiB raw / 242.3 KiB gzip; rebaselined
  // with the same ~4 KiB gzip headroom.
  // Google's consent message on AdSense boards (#246) measured 252,753 B
  // gzip after rebasing on main (provider + gates in the shell; the TCF
  // bridge itself, ~1 KiB gzip, is lazy-loaded on those boards). Raised to
  // 255_000 for ~2.2 KiB of headroom rather than another just-enough raise;
  // accepted by the operator on 2026-10-06.
  // The coming-soon gate route (#250: its route entry plus the root
  // layout's bare branch) measured 742.8 KiB raw (760,627 B) against the
  // 760,000 raw budget, which main had ~0.1 KiB of headroom left on; gzip
  // stayed inside (248.0 of 249.0 KiB). Trimming the route options did not
  // move it past chunking noise (742.7–743.0 KiB). Accepted by the operator
  // on 2026-10-07 as the feature's cost; raw rebaselined with ~7 KB headroom.
  // Localized URL segments: the client router needs the route-template list
  // and the board's own word lists to translate links, so they ride the
  // shell (other languages' words are filtered out at build time). Measured
  // 746.7 KiB raw / 249.4 KiB gzip on an English board; accepted by the
  // operator on 2026-10-09 and rebaselined with the usual headroom.
  // One shell chunk (vite.config.ts `shellChunk`) instead of 87, and private
  // routes' page, error and not-found components moved out of the shell:
  // measured 659.8 KiB raw / 210.1 KiB gzip (675,619 / 215,164 B) against
  // 749.3 / 250.2 before (2026-10-15). Lowered to the measurement plus the
  // usual ~4 KiB gzip headroom so the code cannot drift back unnoticed.
  // @cavuno/board 4.54.0 (distance sort, resume sharing, required response
  // fields) took the shell to 214.4 KiB gzip; main had ~0.1 KiB left.
  // Accepted by the operator on 2026-10-27; rebaselined with the usual
  // ~4 KiB headroom.
  // @cavuno/board 4.55.0 (board-language taxonomy names, time zones, remote
  // labels; #320) took the shell to 673.9 KiB raw against 673.8. Accepted by
  // the operator on 2026-10-28; raw rebaselined with ~4 KB headroom.
  // Digital product pages (#316: products list, product page, download
  // page, the buyer's library): their route registrations, localized route
  // templates and the nav item ride the shell; the page code is split out.
  // Measured 2026-10-29 with @cavuno/board 4.57.0: 699,384 B raw / 222,713 B
  // gzip against main's 690,160 / 219,976 (+9,224 raw / +2,737 gzip). The
  // operator approved up to +2.7 KiB gzip for #316; both budgets are raised
  // by exactly the measured growth, keeping main's headroom.
  // The MCP setup page (/mcp/docs: its route entry, route template and the
  // footer link) measured 703,504 B raw against the 703,224 budget, which
  // main had ~0.4 KiB of headroom left on (686.3 KiB); gzip stayed inside
  // (218.8 of 226.2 KiB). Accepted by the operator on 2026-11-09; raw
  // rebaselined with ~4 KB headroom.
  // Members-only posting (#356): the return path an employer carries through
  // sign-up, the dashboard and the memberships page is validated in those
  // routes' search schemas, which ride the shell. Measured 707,741 B raw
  // against the 707,600 budget (main with @cavuno/board 4.69.0 alone: 707,095);
  // gzip stayed inside (220.0 of 226.2 KiB). The plan cards and checkout are
  // lazy-loaded off the routes. Accepted by the operator on 2026-11-12; raw
  // rebaselined with ~4 KB headroom.
  // The `.md` page URLs and their head link were removed: measured
  // 710,321 B raw / 225,920 B gzip against main's 714,161 / 226,771. Raw
  // lowered to the measurement plus the usual ~4 KB headroom.
  // The MCP consent page (#399: /authorize, its route entry, localized
  // route template and breadcrumb label; the page itself is split out)
  // measured 714,426 B raw against the 714,300 budget, +896 B over main's
  // 713,530; gzip stayed inside (225,806 of 231,637 B). Accepted by the
  // operator on 2026-11-18; raw rebaselined with ~4 KB headroom.
  // The help center (#418: the help home, category and article pages): their
  // route entries, route templates, the header's help search scope, the
  // breadcrumb label and the footer link ride the shell; the page code is
  // split out. Measured 2026-11-25 with @cavuno/board 4.83.0: 721,526 B raw
  // against the 718,400 budget, +3,779 B over main's 717,747; gzip stayed
  // inside (229,822 of 231,637 B). Accepted by the operator on 2026-11-25;
  // raw rebaselined with ~4 KB headroom.
  // Public-route loader splitting (vite.config.ts), route export-leak
  // extraction, lazy private breadcrumbs, and removing jobSearchCopy() from
  // Header dropped the shared shell from 704.7 KiB raw / 224.4 KiB gzip to
  // 678.8 KiB raw / 212.7 KiB gzip (-25.9 KiB raw / -11.7 KiB gzip).
  // Rebaselined with ~4 KiB gzip headroom; the 18 route increments updated
  // below reflect shell→route reassignment (every route's total first-load JS
  // fell -0.4 to -17.6 KiB gzip).
  // Extracting `employers` / `talent-access` out of `root-session.tsx` and
  // splitting leaked route loaders (`matches`, `me.alerts`, `auth.magic-link`,
  // `auth.oauth-complete`, `auth.verify-email`, etc.) dropped the shared shell
  // from 678.8 KiB raw / 212.7 KiB gzip to 655.4 KiB raw / 201.6 KiB gzip
  // (-23.4 KiB raw / -11.1 KiB gzip). Tightened with ~4.5 KiB gzip headroom;
  // route increments updated below reflect shell→route reassignment (every
  // route's total first-load JS fell by -6.3 to -11.0 KiB gzip).
  // Recruitment agencies and confidential jobs (#444, @cavuno/board 4.87.0):
  // the clients and client-request confirm route entries, their localized
  // templates and the SDK's confidential path helpers ride the shell; the
  // pages are split out. Measured 680,739 B raw / 209,041 B gzip against
  // main's ~676,500 raw. Accepted by the operator on 2026-12-08; rebaselined
  // with ~4 KiB headroom. The route budgets raised on that date below are the
  // same feature's cost, measured plus ~4 KiB.
  // Vite+ 1.11.0 (bundler core 8.4.4000), which drops the oxlint override:
  // no code changed, but the bundler splits Base UI's popup internals into
  // two chunks and the job view model into two, which gzip compresses
  // separately. Measured 685,118 B raw against main's 684,447 (+671). Accepted
  // by the operator on 2026-12-18; this budget and the four routes marked
  // below are raised by exactly the measured growth, keeping main's headroom.
  // Shell JS diet (cookie banner + header autocomplete hooks lazy-split out of
  // `__root__`, unused session server-fn stubs removed): measured 661.4 KiB raw
  // / 203.3 KiB gzip (down -7.7 KiB raw / -2.2 KiB gzip from 669.1 / 205.5).
  // Rebaselined tighter; routes that render Card absorb +0.3–1.4 KiB from shell
  // while every route's total first-load JS (shell + route) falls net.
  // Rolldown 1.5 `codeSplitting.inlineChunks: { maxSize: 20_000 }` (2026-12-19):
  // cuts public route JS chunk counts by 68–79% (/ 47→10, /jobs/ 82→22,
  // /companies/ 66→16, /salaries/ 25→8) while reducing route gzip on /,
  // /companies/, /salaries/, and /companies/$slug/. Enabling inlineChunks turns
  // on Rolldown's `__esmMin` module runtime wrapper, adding +6.9 KiB gzip to
  // shared shell (204.0 → 211.0 KiB gzip, after dropping unused speculation
  // rules) and ~8–15% raw wrapper overhead across routes. Accepted by operator
  // on 2026-12-19; rebaselined to measured + ~3–4 KiB headroom.
  shell: { raw: 696_000, gzip: 221_000 },
  // Critical render-blocking root CSS (`typeset.css` scoped to `<Prose>` and
  // duplicate latin Geist `@font-face` removed): measured 176.3 KiB raw /
  // 27.8 KiB gzip (down -16.4 KiB raw / -1.9 KiB gzip from 192.7 / 29.7).
  styles: { raw: 184_500, gzip: 29_000 },
  routeDefault: { raw: 92_000, gzip: 35_000 },
  routes: {
    // The decorative home hero shader is idle-loaded, not initial-route work.
    // Home head + ItemList JSON-LD live in getHomePage, so the ~5 KiB gzip
    // seo client chunk no longer rides the `/` route increment. Rebaseline
    // to measured post-move increment + small headroom.
    // Typo hint (see /auth/verify-email-required): +2,223 / +1,334.
    // Shell→route reassignment after public-route loader splitting (total
    // first-load JS on `/` fell 244.4 → 240.7 KiB gzip, -3.7 KiB).
    // inlineChunks (2026-12-19): 47 → 10 chunks, gzip fell 31.5 → 28.9 KiB.
    '/': { raw: 89_000, gzip: 32_500 },
    // Recharts (`EmployerProfileViewsStat`) and TipTap (`LazyRichTextEditor`)
    // are lazy-split out of initial route JS: 994.5 → 213.7 KiB raw /
    // 323.5 → 84.8 KiB gzip. Rebaselined for inlineChunks raw wrapper (+21 KiB raw).
    '/employers/companies/$slug/profile': { raw: 249_000, gzip: 93_000 },
    // TipTap (`LazyRichTextEditor`) is lazy-split out of `/post`:
    // 691.6 → 261.7 KiB raw / 239.1 → 102.0 KiB gzip. Rebaselined for inlineChunks.
    '/post': { raw: 318_000, gzip: 112_000 },
    // Recharts (`EmployerStatsChart`, already `<Await>`-deferred) is lazy-split
    // out of initial route JS: 556.0 → 192.5 KiB raw / 180.8 → 75.4 KiB gzip.
    '/employers/companies/$slug/': { raw: 230_000, gzip: 83_000 },
    // React Aria's drag-and-drop/grid runtime belongs only to this private
    // workflow; it is intentionally charged here instead of every public URL.
    // Removing the leaked messaging/auth graph from the shell also reassigns
    // 32.6 KiB of shared Base UI code to this route. The route's own chunk is
    // 0.3 KiB smaller than the prior baseline; this narrow raw-only increase
    // records the corrected ownership rather than accepting route growth.
    '/employers/companies/$slug/jobs/$jobId/applicants': {
      // Measurement noise after trunk talent Save/lists landed next to the
      // sourced-rail convert path: 400.5 KiB raw vs the prior 410_000 ceil.
      // 2026-10 dependency refresh (Recharts 3.10 alone is +5.9 KiB gzip on
      // the analytics chart, plus Vite+ 1.0 chunking): measured 445.9 KiB raw
      // / 126.5 KiB gzip.
      raw: 548_000,
      // Sourced-rail convert-on-drop (GridList MIME + convert RPC) added
      // ~0.3 KiB gzip on top of the React Aria drag runtime already charged
      // here. 112 KiB was 109.4; CI measured 109.7.
      gzip: 168_000,
    },
    // Desktop-only enhanced search is lazy shell work. Removing the shared
    // Base UI footer menu also made TanStack attribute more of the remaining
    // dynamic graph here, though this route's total first load still fell.
    // Profile item verification (#332): each item's status badge, its
    // verify or request-review button and the collection verification card
    // render with the page; the email check dialog and its one-time code
    // input load on click. Measured 290,363 B raw / 106,871 B gzip against
    // main's 283,057 / 103,998 (+7,306 / +2,873); both budgets are raised by
    // exactly the measured growth, keeping main's headroom.
    // Later work used up that headroom: main at 1c78723 measured 109,348 B
    // gzip, 25 B under budget. #361 (single-company employer landing) added
    // no code to this route, but it added exports to the shell chunk, which
    // renamed the minified imports in this route's chunks: 109,388 B gzip,
    // 296,514 B raw. Gzip is rebaselined to that measurement plus the same
    // ~2.5 KB headroom #332 left, so renaming churn does not trip the gate.
    // The verify badge, verified tick and its lazily loaded tooltip (#337):
    // 298,082 B raw / 110,153 B gzip against main's 296,514 / 109,388
    // (+1,568 / +765). Raw raised by exactly that growth; gzip still fits.
    // Shell→route reassignment (total first-load JS fell -7.5 KiB gzip).
    '/account': { raw: 375_000, gzip: 132_000 },
    // Pre-existing overflow on main after board-user self-service (#40):
    // this route used the default 80 KiB increment and landed at 113.7 /
    // 38.9. English-only compile dropped it to 103.5 / 35.5. Charge the
    // members surface here instead of the default.
    '/employers/companies/$slug/members': { raw: 240_000, gzip: 88_000 },
    // Recruitment agencies Clients workspace (approved/pending clients list +
    // Request client access dialog with the company search combobox):
    // measured 202,796 B raw / 78,245 B gzip, about the sibling members
    // route. Accepted by the operator on 2026-12-08.
    '/employers/companies/$slug/clients': { raw: 237_000, gzip: 87_000 },
    // The page a client's contact lands on from the confirmation email.
    '/employers/client-requests/confirm': { raw: 92_000, gzip: 35_000 },
    '/auth/sign-up': { raw: 92_000, gzip: 35_000 },
    // Talent lists picker + Save-to-job menu (#95/#96) are charged here with
    // the All-filters sheet, not the shared shell. Anti-slop replaced
    // module mocks with injected list/save seams on those controls;
    // measured 155.7 / 54.7 after that.
    // 2026-10 dependency refresh: measured 167.5 KiB raw / 59.0 KiB gzip.
    // Search distance on a place search (#266): the shared SearchRadiusScope
    // chunk (5.2 KiB raw, already loaded by the location job listings) is
    // now charged here too. Measured 176.1 KiB raw / 60.7 KiB gzip.
    // Saved people on saved searches (ADR-0142): the All / Saved switch
    // (two Buttons, no toggle group), the stage filter, the Saved view's
    // paging and empty states, and the list-membership Save menu. Measured
    // 177.6 KiB raw / 61.3 KiB gzip (181,847 / 62,783 B) against 170.5 / 59.2
    // on main; the pipeline-stage join was split out of the kanban
    // view-model so it does not drag the kanban's copy along. The operator
    // accepted this cost (2026-10-12); budget is the measurement plus ~3%.
    // With both, measured 183.6 KiB raw / 63.0 KiB gzip (187,958 / 64,506
    // B); includes #266's radius control; Saved-people raise accepted by the
    // operator 2026-10-12. Budget is the measurement plus ~3%.
    // The one-chunk shell (2026-10-15) moved code only private routes and
    // /talent/ share out of the shell, so it is charged here: measured 200.5
    // KiB raw / 69.2 KiB gzip (205,282 / 70,822 B) while the route's total
    // first load fell from 313.3 to 279.3 KiB gzip. Budget is the
    // measurement plus ~3%.
    // Custom field display (every field type on the talent, company and job
    // pages): the shared field view model and display component load on every
    // route that renders a job, talent or company detail. The gallery's larger
    // view loads on click and is not counted. Raised by exactly the measured
    // growth against main (2026-11-12), keeping main's headroom.
    // Measured +12,484 B raw / +5,538 B gzip.
    // Shell→route reassignment (total first-load JS fell -5.7 KiB gzip).
    '/talent/': { raw: 448_000, gzip: 159_000 },
    // The talent location page renders the /talent/ directory view filtered
    // to one place, so it loads the same code: measured 325.4 KiB raw /
    // 120.1 KiB gzip against /talent/'s 325.2 / 120.0 (2026-10-15). Same
    // budget as /talent/.
    // Custom field display, as /talent/: +12,484 / +5,539.
    // Shell→route reassignment, as /talent/.
    // Main at 4e45b9d2 measured 373,797 B raw / 142,985 B gzip (15 B under
    // budget); changing localized-path in the shell changed the shell hash
    // imported by ~70 tiny chunks, shifting gzip to 143,047 B while raw fell
    // (-15 B raw, 0 raw growth on all other chunks). Add 500 B gzip noise
    // headroom (like /account above); raw budget stays 375_000.
    '/talent/locations/$location': { raw: 448_000, gzip: 159_000 },
    // TanStack Start 1.0's manifest lists every chunk a route's lazy code
    // imports; 1.168 left out transitive imports, so these routes were
    // measured short and loaded the rest without a preload. The bytes did not
    // change (checked by following every import in both builds). Every route
    // budget below this line, and the values of the ones above that it
    // exceeded, are the complete measurement plus ~3% (2026-10-15).
    // Shell→route reassignment (shared shell fell -11.7 KiB gzip).
    // TipTap (`LazyRichTextEditor`) is lazy-split out of EmployerJobForm:
    // 716.4 / 712.2 → 286.6 / 282.3 KiB raw, 248.3 / 246.3 → 111.2 / 109.2 KiB gzip.
    '/employers/companies/$slug/jobs/new': { raw: 346_000, gzip: 125_000 },
    '/employers/companies/$slug/jobs/$jobId/edit': {
      raw: 342_000,
      gzip: 124_000,
    },
    // Custom field display on the job search detail pane (see /talent/):
    // measured +10,572 / +4,605 on the location listings, +10,565 / +4,618 on
    // the others.
    '/jobs/locations/$location/$keyword': { raw: 348_000, gzip: 127_000 },
    '/jobs/locations/$location/skills/$skill': { raw: 348_000, gzip: 127_000 },
    '/jobs/locations/$location/': { raw: 348_000, gzip: 127_000 },
    '/jobs/$keyword': { raw: 278_000, gzip: 103_000 },
    '/jobs/skills/$skill': { raw: 278_000, gzip: 103_000 },
    '/jobs/': { raw: 268_000, gzip: 100_000 },
    // Confidential counterparty label masking (+0.2 KiB gzip): measured 85.6 KiB gzip.
    '/messages': { raw: 278_000, gzip: 98_000 },
    // Shell→route reassignment (shared shell fell -11.7 KiB gzip).
    // Vite+ 1.11.0 chunk split (see shell): +1,188 B gzip.
    '/me/alerts': { raw: 219_000, gzip: 79_500 },
    // Recruitment agency organization-type selector + agency badges: measured 184.1 KiB raw.
    '/employers/dashboard': { raw: 213_000, gzip: 77_000 },
    // Custom field display (see /talent/): +9,893 / +4,131; shell→route
    // reassignment after public-route loader splitting.
    // Vite+ 1.11.0 chunk split (see shell): +1,117 B gzip.
    '/matches': { raw: 223_000, gzip: 83_000 },
    // Custom field display on the company detail pane (see /talent/):
    // measured +11,741 B raw / +5,383 B gzip on both; shell→route reassignment
    // (total first-load JS on /companies/ fell -2.2 KiB gzip).
    // Vite+ 1.11.0 chunk split (see shell): +1,109 B gzip.
    '/companies/markets/$market': { raw: 188_000, gzip: 66_500 },
    // Vite+ 1.11.0 chunk split (see shell): +1,112 B gzip.
    '/companies/': { raw: 186_000, gzip: 65_500 },
    // Digital products (2026-10-26). The store listing reuses the companies
    // list-and-detail split (search, Select filters, cursor pagination), so it
    // is budgeted like /companies/: measured 137.5 KiB raw / 52.8 KiB gzip.
    // The product page loads its checkout form and the Stripe mount lazily,
    // when the buyer starts buying: measured 100.9 KiB raw / 38.3 KiB gzip.
    // Both with the usual ~4 KiB gzip headroom.
    '/products/': { raw: 162_000, gzip: 58_000 },
    '/products/$productSlug': { raw: 108_000, gzip: 43_500 },
    // Saved-job pagination makes the full saved collection reachable. Its
    // shared cursor controls add ~1.6 KiB gzip (42.2 -> 43.8 KiB measured);
    // retain roughly the original 1.3 KiB headroom on this private route.
    // Custom field display (see /talent/): +10,550 / +4,623; shell→route
    // reassignment (shared shell fell -11.7 KiB gzip).
    '/saved-jobs': { raw: 192_000, gzip: 69_000 },
    // Custom field display (see /talent/): +10,566 / +4,639.
    // Typo hint (see /auth/verify-email-required): +2,034 / +1,194.
    // Shell→route reassignment (total first-load JS fell -0.4 KiB gzip).
    '/companies/$companySlug/jobs/$jobSlug': { raw: 194_000, gzip: 70_000 },
    // The public profile's "Verified" badge on experience and education
    // (#332), with its two labels: measured 113,502 B raw / 43,120 B gzip
    // against main's 112,747 / 42,815 (+755 / +305). Raised by exactly the
    // measured growth, keeping main's headroom.
    // Custom field display (see /talent/): +12,464 / +5,543, then +201 B
    // gzip for the review fixes (phone extensions, typed talent placement).
    // The verified tick with its tooltip (#337): +1,148 B raw / +542 B gzip
    // measured before main's custom fields landed, most of it the list of
    // files the lazily loaded tooltip fetches on hover. Raised by that growth.
    // Wide tables in rendered API HTML scroll inside their own box (Prose
    // wraps them, src/lib/scrollable-tables.ts): measured 127,768 B raw /
    // 49,618 B gzip against main's 127,575 / 49,487 (+193 / +131). Raised by
    // exactly the measured growth, keeping main's headroom.
    // The free talent trial (#401): the unlock gate and confirmation say
    // when an unlock is free, with its plural message. Measured 128,759 B
    // raw / 49,917 B gzip against main's 127,781 / 49,657 (+978 / +260).
    // Raised by exactly the measured growth, keeping main's headroom.
    // Typo hint (see /auth/verify-email-required): +267 / +217, the
    // refused-domain message in the shared error messages.
    // Shell→route reassignment (total first-load JS fell -7.6 KiB gzip).
    '/p/$handle': { raw: 166_000, gzip: 58_000 },
    // /email-preferences as section cards: one switch for all job alerts,
    // and a ⋯ menu per alert to pause, resume or delete it. Main measured
    // 79,619 B raw / 29,653 B gzip against the 80,000 / 30,000 default
    // (381 / 347 B left); this measured 162,326 / 60,712 (+82,707 /
    // +31,059). Nearly all of it is Base UI's Menu (the DropdownMenu, its
    // positioner and pointer interactions), which the approved design uses
    // for the per-alert menu. Raised by exactly the measured growth, keeping
    // main's headroom; accepted by the operator on 2026-11-18.
    // One Job emails card (#421): a switch per alert and for job matches,
    // and the master switch that turns them all off or back on. Measured
    // 163,080 B raw / 61,243 B gzip against main's 162,428 / 60,943 (+652 /
    // +300), all route code and messages; the ⋯ menu was already loaded.
    // Raised by exactly the measured growth, keeping main's headroom.
    // Shell→route reassignment (shared shell fell -11.7 KiB gzip).
    '/email-preferences': { raw: 200_000, gzip: 73_000 },
    // The Connected assistants card (list and disconnect the AI assistants
    // a person has signed in to the board's MCP server). Main measured
    // 99,432 B raw / 37,069 B gzip against 100,500 / 37,500 (1,068 / 431 B
    // left); this measured 104,028 / 38,690 (+4,596 / +1,621): the card,
    // its messages and the Item list component's chunk. Raised by exactly
    // the measured growth, keeping main's headroom.
    // Scopes on the Connected assistants card (#425): each connection's
    // approved access as labels, in the board's language (the labels chunk,
    // without the consent page's descriptions). Measured 106,206 B raw /
    // 39,422 B gzip against main's 103,983 / 38,691 (+2,223 / +731).
    // Raised by exactly the measured growth, keeping main's headroom;
    // accepted by the operator on 2026-11-24.
    // Shell→route reassignment (shared shell fell -11.7 KiB gzip).
    '/settings': { raw: 149_000, gzip: 54_000 },
    // The MCP consent page's scope picker (#425): a checkbox per scope with
    // its translated label, sentence and badges, for personal agents that
    // ask for fine scopes. Main measured 68,490 B raw / 27,925 B gzip
    // against the 80,000 / 30,000 default; this measured 75,353 / 30,081
    // (+6,863 / +2,156). Raised by exactly the measured growth over the
    // default, keeping main's headroom; accepted by the operator on
    // 2026-11-24.
    '/authorize': { raw: 102_000, gzip: 37_500 },
    // The email typo hint ("Did you mean jane@gmail.com?") on sign-up and
    // the job alert form: the hint, its message, and the refused-domain
    // messages (alone, and with the correction in the same line). The domain checker itself loads on the first blur. Raised
    // by exactly the measured growth over main, keeping main's headroom.
    // Measured 90,536 B raw / 37,266 B gzip against main's 87,951 / 35,768
    // (+2,585 / +1,498); the sign-up form shares this route's auth chunk.
    // Shell→route reassignment (shared shell fell -11.7 KiB gzip).
    '/auth/verify-email-required': { raw: 124_000, gzip: 48_000 },
    // Typo hint (see /auth/verify-email-required): +2,396 / +1,349;
    // shell→route reassignment.
    '/employers/invites/accept': { raw: 117_000, gzip: 43_500 },
    // Shell→route reassignment after auth route loader extraction (shared shell
    // fell -11.1 KiB gzip; total first-load JS fell -9.8+ KiB gzip on both).
    '/auth/sign-in': { raw: 94_000, gzip: 36_500 },
    '/auth/employer/sign-up': { raw: 95_000, gzip: 37_000 },
    // Shell→route reassignment after Card left the shared shell (total
    // first-load JS fell net on both routes).
    '/companies/$companySlug/': { raw: 86_000, gzip: 31_500 },
    '/tip': { raw: 88_000, gzip: 32_500 },
  },
};

function unique(values) {
  return [...new Set(values)];
}

function assetPath(publicPath) {
  if (!publicPath.startsWith('/assets/')) {
    throw new Error(`unexpected client asset path: ${publicPath}`);
  }
  return resolve(clientRoot, publicPath.slice(1));
}

function measure(files) {
  return files.reduce(
    (total, file) => {
      const bytes = readFileSync(assetPath(file));
      total.raw += bytes.length;
      total.gzip += gzipSync(bytes).length;
      return total;
    },
    { raw: 0, gzip: 0 },
  );
}

function rank(files) {
  return files
    .map((file) => ({ file, ...measure([file]) }))
    .sort((a, b) => b.gzip - a.gzip);
}

function format(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function overBudget(label, size, budget, failures) {
  for (const key of ['raw', 'gzip']) {
    if (size[key] <= budget[key]) continue;
    failures.push(
      `${label} ${key} is ${format(size[key])}; budget ${format(budget[key])}`,
    );
  }
}

const manifestFiles = readdirSync(serverAssets).filter(
  (name) =>
    name.startsWith('_tanstack-start-manifest_v-') && name.endsWith('.js'),
);
if (manifestFiles.length !== 1) {
  throw new Error(
    `expected one TanStack Start manifest in dist/server/assets; found ${manifestFiles.length}. Run pnpm run build first.`,
  );
}

const manifestModule = await import(
  pathToFileURL(join(serverAssets, manifestFiles[0])).href
);
const routes = manifestModule.tsrStartManifest().routes;
const rootRoute = routes.__root__;
if (!rootRoute)
  throw new Error('TanStack Start manifest has no __root__ route');

/** Extract route preload hrefs moved into post-CSS inline scripts. */
function deferredPreloadsFromScripts(scripts) {
  const out = [];
  for (const script of scripts ?? []) {
    const match = script.children?.match(/var p=\[([^\]]*)\];/);
    if (!match) continue;
    for (const hrefMatch of match[1].matchAll(/"(\/assets\/[^"]+)"/g)) {
      out.push(hrefMatch[1]);
    }
  }
  return out;
}

// The entry is an inline `import("…")` loader rather than a `src` script
// (scripts/shell-entry-after-styles-plugin.mjs), and so is no longer among
// the root's preloads either.
const shellFiles = unique([
  ...(rootRoute.preloads ?? []),
  ...deferredPreloadsFromScripts(rootRoute.scripts),
  ...(rootRoute.scripts ?? [])
    .map(
      (script) =>
        script.attrs?.src ?? script.children?.match(/^import\("(.+)"\)$/)?.[1],
    )
    .filter(Boolean),
]);
const shellSize = measure(shellFiles);

// Measure critical render-blocking stylesheets attached to `__root__`
// (route-scoped CSS like `typeset.css` on `<Prose>` loads lazily only on
// rich-text routes and must not be charged to every page's global CSS).
const rootCssFiles = unique(
  (rootRoute.css ?? [])
    .map((item) =>
      // Start's generated manifest stores CSS entries as strings or `{ href }`.
      // oxlint-disable-next-line anti-slop/no-runtime-typeof
      typeof item === 'string' ? item : (item?.href ?? ''),
    )
    .filter((href) => href.startsWith('/assets/') && href.endsWith('.css')),
);
const styleFiles =
  rootCssFiles.length > 0
    ? rootCssFiles
    : readdirSync(resolve(clientRoot, 'assets'))
        .filter((name) => name.endsWith('.css'))
        .map((name) => `/assets/${name}`);
const styleSize = measure(styleFiles);

const routeRows = Object.entries(routes)
  .filter(([routeId]) => routeId !== '__root__')
  .map(([routeId, route]) => {
    const files = unique([
      ...(route.preloads ?? []),
      ...deferredPreloadsFromScripts(route.scripts),
    ]).filter((file) => !shellFiles.includes(file));
    return { routeId, files, size: measure(files) };
  })
  .sort((a, b) => b.size.gzip - a.size.gzip);

const failures = [];
overBudget('shared shell', shellSize, BUDGETS.shell, failures);
overBudget('global styles', styleSize, BUDGETS.styles, failures);
for (const row of routeRows) {
  overBudget(
    `route ${row.routeId}`,
    row.size,
    BUDGETS.routes[row.routeId] ?? BUDGETS.routeDefault,
    failures,
  );
}

console.log(
  `shared shell  ${format(shellSize.raw)} raw / ${format(shellSize.gzip)} gzip (${shellFiles.length} files)`,
);
console.log('largest shared-shell assets:');
for (const asset of rank(shellFiles).slice(0, 5)) {
  console.log(
    `  ${asset.file.padEnd(58)} ${format(asset.raw).padStart(10)} raw / ${format(asset.gzip).padStart(10)} gzip`,
  );
}
console.log(
  `global styles ${format(styleSize.raw)} raw / ${format(styleSize.gzip)} gzip (${styleFiles.length} files)`,
);
console.log('largest route increments:');
for (const row of routeRows.slice(0, 8)) {
  console.log(
    `  ${row.routeId.padEnd(58)} ${format(row.size.raw).padStart(10)} raw / ${format(row.size.gzip).padStart(10)} gzip`,
  );
}

if (failures.length > 0) {
  console.error('\nBundle budget failures:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('\nBundle budgets pass.');
