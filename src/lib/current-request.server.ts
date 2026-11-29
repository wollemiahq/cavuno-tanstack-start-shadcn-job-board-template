import { getRequest } from '@tanstack/react-start/server';

/**
 * Returns the active incoming `Request` when inside a server handler/SSR
 * render, or `undefined` in isolated unit tests outside a request context.
 */
export function tryGetRequest(): Request | undefined {
  try {
    return getRequest();
  } catch {
    return undefined;
  }
}
