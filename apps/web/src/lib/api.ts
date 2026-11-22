import { safeReturnTo } from './return-to';

const CSRF_COOKIE = 'taxsuite_csrf';
const CSRF_HEADER = 'x-csrf-token';
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface ApiFetchOptions extends RequestInit {
  /** Set false for background probes (for example a session bar) that must not navigate. */
  redirectOnUnauthorized?: boolean;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  for (const entry of document.cookie.split(';')) {
    const [key, ...rest] = entry.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

function mergeHeaders(input: RequestInfo | URL, init: RequestInit): Headers {
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  return headers;
}

/**
 * Browser API client. It keeps the server-side CSRF double-submit contract:
 * unsafe methods carry the readable cookie value in x-csrf-token, and a 401
 * sends the user to the sign-in page with the current path as a safe return
 * destination. Responses are returned unchanged.
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init: ApiFetchOptions = {},
): Promise<Response> {
  const { redirectOnUnauthorized = true, ...requestInit } = init;
  const method = (
    requestInit.method ?? (input instanceof Request ? input.method : 'GET')
  ).toUpperCase();
  const headers = mergeHeaders(input, requestInit);

  if (UNSAFE_METHODS.has(method) && !headers.has(CSRF_HEADER)) {
    const token = readCookie(CSRF_COOKIE);
    if (token) headers.set(CSRF_HEADER, token);
  }

  const response = await fetch(input, {
    ...requestInit,
    headers,
    credentials: requestInit.credentials ?? 'include',
  });

  if (
    response.status === 401 &&
    redirectOnUnauthorized &&
    typeof window !== 'undefined' &&
    !window.location.pathname.startsWith('/sign-in')
  ) {
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const returnTo = safeReturnTo(current);
    window.location.assign(`/sign-in?expired=1&returnTo=${encodeURIComponent(returnTo)}`);
  }

  return response;
}
