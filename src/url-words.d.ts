/** The board's URL words, filtered at build time to its compiled locales
 * (scripts/url-words-plugin.mjs). */
declare module 'virtual:url-words' {
  const words: Readonly<Record<string, Readonly<Record<string, string>>>>;
  export default words;
}

/** Each segment's retired words from src/url-words-previous.json, filtered
 * the same way. */
declare module 'virtual:url-words-previous' {
  const previous: Readonly<
    Record<string, Readonly<Record<string, readonly string[]>>>
  >;
  export default previous;
}

/** The client build's chunk import map as a `<script type="importmap">` tag,
 * or '' in dev and tests (scripts/chunk-import-map-plugin.mjs). */
declare module 'virtual:chunk-import-map' {
  const tag: string;
  export default tag;
}
