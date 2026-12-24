/**
 * Chunk import map gate for the running production build.
 *
 * With `build.chunkImportMap`, chunks import each other through keys that
 * only the import map resolves. A page served without the map loads no
 * chunk at all and never becomes interactive, so a TanStack Start or React
 * upgrade that stops src/lib/chunk-import-map.ts from adding it must fail
 * here, not on customer boards.
 *
 * Each document must carry exactly one import map, ahead of the first
 * modulepreload, module script or dynamic import, and every file it maps
 * to must exist in dist/client.
 *
 *   node scripts/check-import-map.mjs http://localhost:4173
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const base = process.argv[2];
if (!base) {
  console.error('usage: node scripts/check-import-map.mjs <base-url>');
  process.exit(2);
}

const clientRoot = resolve(process.cwd(), 'dist/client');
const IMPORT_MAP_RE =
  /<script\b[^>]*\btype=(?:"importmap"|'importmap'|importmap)[^>]*>([\s\S]*?)<\/script>/gi;
const MODULE_LOAD_RE = /rel="?modulepreload|type="?module\b|\bimport\(/;

/** A job detail page from the board's own sitemap, so the path is real. */
async function jobDetailPath() {
  const res = await fetch(new URL('/sitemap/jobs-details.xml', base));
  const xml = res.ok ? await res.text() : '';
  const loc = xml.match(/<loc>([^<]+)<\/loc>/)?.[1];
  return loc ? new URL(loc).pathname : undefined;
}

const detail = await jobDetailPath();
const paths = [
  '/',
  '/jobs',
  // Twice: the second request can be answered from the public HTML cache.
  '/jobs',
  '/companies',
  '/blog',
  ...(detail ? [detail] : []),
  '/this-page-does-not-exist-import-map-check',
];

const failures = [];
if (!detail) failures.push('no job detail page in /sitemap/jobs-details.xml');

for (const path of paths) {
  const res = await fetch(new URL(path, base));
  const html = await res.text();
  if (!res.headers.get('content-type')?.includes('text/html')) {
    failures.push(`${path}: HTTP ${res.status} is not an HTML document`);
    continue;
  }
  const maps = [...html.matchAll(IMPORT_MAP_RE)];
  const firstLoad = html.search(MODULE_LOAD_RE);
  if (maps.length !== 1) {
    failures.push(`${path}: ${maps.length} import maps, expected 1`);
    continue;
  }
  if (firstLoad === -1) {
    failures.push(`${path}: no modulepreload or module script to check`);
    continue;
  }
  if (maps[0].index > firstLoad) {
    failures.push(`${path}: import map comes after the first module load`);
    continue;
  }
  let imports;
  try {
    imports = Object.values(JSON.parse(maps[0][1]).imports ?? {});
  } catch {
    failures.push(`${path}: import map is not valid JSON`);
    continue;
  }
  if (imports.length === 0) {
    failures.push(`${path}: import map is empty`);
    continue;
  }
  const missing = imports.filter(
    (href) => !existsSync(join(clientRoot, new URL(href, base).pathname)),
  );
  if (missing.length > 0) {
    failures.push(
      `${path}: map points to missing files: ${missing.slice(0, 3).join(', ')}`,
    );
    continue;
  }
  console.log(
    `ok   ${path} (HTTP ${res.status}, ${imports.length} chunks mapped)`,
  );
}

for (const failure of failures) console.error(`FAIL ${failure}`);
if (failures.length > 0) process.exit(1);
console.log('Import map present on every checked document.');
