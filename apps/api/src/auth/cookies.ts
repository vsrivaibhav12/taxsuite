export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(raw);
    } catch {
      cookies[name] = raw;
    }
  }
  return cookies;
}

export function encodeCookieValue(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

export function decodeCookieValue(value: string): string {
  return Buffer.from(value, 'base64url').toString('utf8');
}
