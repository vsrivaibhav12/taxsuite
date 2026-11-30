import { apiFetch } from './api';

/**
 * One shared lookup of the signed-in session and the firm's members for the whole canvas. The
 * command bar and each drawer used to fetch these on their own; concurrent callers now share one
 * request, and the result is reused for a minute. A failed lookup is not cached.
 */
const TTL_MS = 60_000;

interface Entry {
  at: number;
  promise: Promise<unknown>;
}

const entries = new Map<string, Entry>();

function shared<T>(key: string, url: string): Promise<T | null> {
  const found = entries.get(key);
  if (found && Date.now() - found.at < TTL_MS) return found.promise as Promise<T | null>;
  const promise: Promise<T | null> = apiFetch(url, { redirectOnUnauthorized: false })
    .then(async (response) => (response.ok ? ((await response.json()) as T) : null))
    .catch(() => null)
    .then((value) => {
      if (value === null) entries.delete(key);
      return value;
    });
  entries.set(key, { at: Date.now(), promise });
  return promise;
}

export interface SessionSummary {
  userId: string;
  roles: string[];
  [field: string]: unknown;
}

export function loadSession<T extends object = SessionSummary>(): Promise<T | null> {
  return shared<T>('session', '/api/v1/auth/me');
}

export function loadFirmMembers<T>(): Promise<{ items?: T[] } | null> {
  return shared<{ items?: T[] }>('firm-members', '/api/v1/firm-members');
}

/** For tests and sign-out. */
export function clearSessionCache(): void {
  entries.clear();
}
