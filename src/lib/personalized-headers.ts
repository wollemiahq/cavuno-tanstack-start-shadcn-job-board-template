/**
 * True when outbound Board API headers carry viewer or board-password
 * credentials (`Authorization` or `X-Board-Access`). Per-isolate and
 * per-request read caches must bypass personalized reads so authed/gated
 * responses are never shared across viewers.
 */
export function hasPersonalizedHeaders(
  headers: Record<string, string>,
): boolean {
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (
      lower === 'authorization' ||
      lower === 'x-board-access' ||
      lower === 'x-cavuno-editor-scenario'
    )
      return true;
  }
  return false;
}
