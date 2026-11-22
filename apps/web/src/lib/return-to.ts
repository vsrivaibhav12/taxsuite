const SIGN_IN_PATH = '/sign-in';

/**
 * Only same-origin absolute paths may be used as a post-login destination.
 * Anything else (protocol-relative, absolute URLs, backslashes, sign-in loops)
 * falls back to the home page, so the value can never become an open redirect.
 */
export function safeReturnTo(value: string | null | undefined, fallback = '/'): string {
  if (!value) return fallback;
  const candidate = value.trim();
  if (!candidate.startsWith('/') || candidate.startsWith('//')) return fallback;
  if (candidate.includes('\\')) return fallback;
  for (const character of candidate) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) return fallback;
  }
  if (candidate === SIGN_IN_PATH || candidate.startsWith(`${SIGN_IN_PATH}?`)) return fallback;
  return candidate;
}
