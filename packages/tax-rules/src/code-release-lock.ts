import { createHash } from 'node:crypto';
import { createAy202627Bundle, type RuleBundle } from '@taxsuite/tax-engine';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * SHA-256 over the canonical JSON of everything a bundle can change a result with: the release
 * reference, every parameter, every citation and every source reference. Key order never matters.
 * Used to hash-lock releases that live in code (R7).
 */
export function bundleFingerprint(bundle: RuleBundle): string {
  return createHash('sha256')
    .update(
      canonical({
        release: bundle.release,
        parameters: bundle.parameters,
        parameterSources: bundle.parameterSources ?? {},
        sourceReferences: bundle.sourceReferences,
      }),
      'utf8',
    )
    .digest('hex');
}

export interface CodeReleaseLockEntry {
  release_code: string;
  bundle_sha256: string;
  /** Set to true by the owner once the release is VERIFIED; a verified release can never be re-locked. */
  owner_verified: boolean;
  locked_at: string;
}

export interface CodeReleaseLock {
  version: 1;
  releases: Record<string, CodeReleaseLockEntry>;
}

/** Releases whose parameters live in code rather than in `releases/*.yml`. */
export function codeReleases(): RuleBundle[] {
  return [createAy202627Bundle()];
}

/**
 * Compares every in-code release with the lock. A release that is missing from the lock, or whose
 * bundle differs from the locked hash, is a problem: a released bundle is never edited in place
 * (R7); a changed bundle needs a new release code, or, while the release is still owner-unverified,
 * an explicit `lock:code-releases` that records the new hash.
 */
export function checkCodeReleaseLock(
  lock: CodeReleaseLock,
  bundles: readonly RuleBundle[] = codeReleases(),
): string[] {
  const problems: string[] = [];
  for (const bundle of bundles) {
    const id = bundle.release.id;
    const entry = lock.releases[id];
    const code = bundle.release.releaseCode;
    if (!entry) {
      problems.push(`${code}: in-code release is not locked; run lock:code-releases`);
    } else if (entry.bundle_sha256 !== bundleFingerprint(bundle)) {
      problems.push(
        `${code}: bundle changed after it was locked (R7)${
          entry.owner_verified
            ? '; it is owner-verified, so issue a new release code instead'
            : '; if the change is intended, run lock:code-releases and record it in the assumption register'
        }`,
      );
    }
  }
  for (const [id, entry] of Object.entries(lock.releases)) {
    if (!bundles.some((bundle) => bundle.release.id === id)) {
      problems.push(`${entry.release_code}: locked in-code release no longer exists`);
    }
  }
  return problems;
}

/** The new lock, keeping `locked_at` and refusing to re-lock an owner-verified release. */
export function buildCodeReleaseLock(
  previous: CodeReleaseLock,
  now: string,
  bundles: readonly RuleBundle[] = codeReleases(),
): { lock: CodeReleaseLock; problems: string[] } {
  const problems: string[] = [];
  const releases: Record<string, CodeReleaseLockEntry> = {};
  for (const bundle of bundles) {
    const id = bundle.release.id;
    const hash = bundleFingerprint(bundle);
    const existing = previous.releases[id];
    if (existing?.owner_verified && existing.bundle_sha256 !== hash) {
      problems.push(`${bundle.release.releaseCode}: owner-verified; issue a new release code`);
      continue;
    }
    releases[id] = {
      release_code: bundle.release.releaseCode,
      bundle_sha256: hash,
      owner_verified: existing?.owner_verified ?? false,
      locked_at: existing && existing.bundle_sha256 === hash ? existing.locked_at : now,
    };
  }
  return { lock: { version: 1, releases }, problems };
}
