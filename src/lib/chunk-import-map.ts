import chunkImportMap from 'virtual:chunk-import-map';

const HEAD = new TextEncoder().encode('<head>');
// The document's `<head>` is in the first bytes Start streams; give up past
// this rather than buffer a body that has none.
const MAX_SCAN_BYTES = 16_384;

function indexOfHead(bytes: Uint8Array): number {
  outer: for (let i = 0; i + HEAD.length <= bytes.length; i++) {
    for (let j = 0; j < HEAD.length; j++) {
      if (bytes[i + j] !== HEAD[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/**
 * Put the chunk import map first in an HTML document's `<head>`, before any
 * module script or modulepreload resolves a chunk through it
 * (scripts/chunk-import-map-plugin.mjs). Other responses, and builds
 * without a map, pass through unchanged.
 */
export function withChunkImportMap(
  body: ReadableStream<Uint8Array> | null,
  headers: Headers,
  tag: string = chunkImportMap,
): ReadableStream<Uint8Array> | null {
  if (
    body === null ||
    tag === '' ||
    !headers.get('content-type')?.includes('text/html')
  ) {
    return body;
  }
  headers.delete('content-length');
  const tagBytes = new TextEncoder().encode(tag);
  let pending = new Uint8Array(0);
  let inserted = false;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (inserted) {
          controller.enqueue(chunk);
          return;
        }
        const joined = new Uint8Array(pending.length + chunk.length);
        joined.set(pending);
        joined.set(chunk, pending.length);
        const at = indexOfHead(joined);
        if (at === -1 && joined.length < MAX_SCAN_BYTES) {
          pending = joined;
          return;
        }
        inserted = true;
        pending = new Uint8Array(0);
        if (at === -1) {
          controller.enqueue(joined);
          return;
        }
        const end = at + HEAD.length;
        controller.enqueue(joined.subarray(0, end));
        controller.enqueue(tagBytes);
        controller.enqueue(joined.subarray(end));
      },
      flush(controller) {
        if (pending.length > 0) controller.enqueue(pending);
      },
    }),
  );
}
