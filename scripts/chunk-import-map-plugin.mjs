/**
 * `virtual:chunk-import-map` — the client build's chunk import map
 * (`build.chunkImportMap`) as a `<script type="importmap">` tag, for the
 * server entry to put first in every document's `<head>`.
 *
 * With the option on, chunks import each other through stable keys that only
 * the import map resolves, so an edit re-hashes the chunks that changed and
 * not every chunk that imports them. Vite injects the map into `index.html`;
 * TanStack Start renders its documents on the server, so this plugin carries
 * the map from the client build (which runs first) into the server build,
 * and removes `importmap.json` from the public client output.
 *
 * Dev, tests, and a build without the option export an empty string.
 */

const MODULE_ID = 'virtual:chunk-import-map';
const RESOLVED_ID = `\0${MODULE_ID}`;
const IMPORT_MAP_FILE = 'importmap.json';

/** @returns {import('vite').Plugin} */
export function chunkImportMapPlugin() {
  let tag = '';
  return {
    name: 'cavuno:chunk-import-map',
    generateBundle(_options, bundle) {
      if (this.environment?.name !== 'client') return;
      const asset = bundle[IMPORT_MAP_FILE];
      if (asset?.type !== 'asset') return;
      const source =
        asset.source instanceof Uint8Array
          ? new TextDecoder().decode(asset.source)
          : asset.source;
      // `<` cannot close the script early once escaped; JSON keeps the value.
      tag = `<script type="importmap">${source.replaceAll('<', '\\u003c')}</script>`;
      delete bundle[IMPORT_MAP_FILE];
    },
    resolveId(id) {
      return id === MODULE_ID ? RESOLVED_ID : undefined;
    },
    load(id) {
      return id === RESOLVED_ID
        ? `export default ${JSON.stringify(tag)};\n`
        : undefined;
    },
  };
}
