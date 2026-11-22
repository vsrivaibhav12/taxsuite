import type { RuleRelease } from './release-validation.js';

export type ParameterChangeKind = 'ADDED' | 'REMOVED' | 'CHANGED';

export interface ParameterChange {
  code: string;
  kind: ParameterChangeKind;
  before?: unknown;
  after?: unknown;
  /** True when only metadata (description, dates, citation) differs. */
  metadataOnly: boolean;
}

export interface SourceChange {
  sourceId: string;
  kind: ParameterChangeKind;
  beforeSha256?: string;
  afterSha256?: string;
}

export interface ReleaseComparison {
  from: { releaseId: string; releaseCode: string; status: RuleRelease['status'] };
  to: { releaseId: string; releaseCode: string; status: RuleRelease['status'] };
  parameters: ParameterChange[];
  legalSources: SourceChange[];
  /** Any parameter or source change requires a fresh CA review before release. */
  requiresCaReview: boolean;
}

/**
 * Compares two releases of the same framework and period. A change to a value,
 * its effective dates, its citation or its source hash is a material change:
 * released bundles are immutable (R7), so the comparison exists to justify a
 * new release rather than to authorise an in-place edit.
 */
export function compareReleases(before: RuleRelease, after: RuleRelease): ReleaseComparison {
  if (before.framework !== after.framework || before.period_code !== after.period_code) {
    throw new Error(
      `Cannot compare releases across periods: ${before.framework}/${before.period_code} and ${after.framework}/${after.period_code}`,
    );
  }

  const parameters: ParameterChange[] = [];
  const codes = new Set([...Object.keys(before.parameters), ...Object.keys(after.parameters)]);
  for (const code of [...codes].sort()) {
    const previous = before.parameters[code];
    const next = after.parameters[code];
    if (!previous && next) {
      parameters.push({ code, kind: 'ADDED', after: next.value, metadataOnly: false });
    } else if (previous && !next) {
      parameters.push({ code, kind: 'REMOVED', before: previous.value, metadataOnly: false });
    } else if (previous && next) {
      const material = !sameValue(previous.value, next.value);
      const metadataOnly =
        !material &&
        (previous.legal_provision !== next.legal_provision ||
          previous.source_id !== next.source_id ||
          previous.effective_from !== next.effective_from ||
          (previous.effective_to ?? null) !== (next.effective_to ?? null) ||
          previous.description !== next.description);
      if (material || metadataOnly) {
        parameters.push({
          code,
          kind: 'CHANGED',
          before: previous.value,
          after: next.value,
          metadataOnly,
        });
      }
    }
  }

  const legalSources: SourceChange[] = [];
  const previousSources = new Map(before.legal_sources.map((source) => [source.source_id, source]));
  const nextSources = new Map(after.legal_sources.map((source) => [source.source_id, source]));
  for (const sourceId of [...new Set([...previousSources.keys(), ...nextSources.keys()])].sort()) {
    const previous = previousSources.get(sourceId);
    const next = nextSources.get(sourceId);
    if (!previous && next) {
      legalSources.push({ sourceId, kind: 'ADDED', afterSha256: next.source_sha256 });
    } else if (previous && !next) {
      legalSources.push({ sourceId, kind: 'REMOVED', beforeSha256: previous.source_sha256 });
    } else if (previous && next && previous.source_sha256 !== next.source_sha256) {
      legalSources.push({
        sourceId,
        kind: 'CHANGED',
        beforeSha256: previous.source_sha256,
        afterSha256: next.source_sha256,
      });
    }
  }

  return {
    from: {
      releaseId: before.release_id,
      releaseCode: before.release_code,
      status: before.status,
    },
    to: { releaseId: after.release_id, releaseCode: after.release_code, status: after.status },
    parameters,
    legalSources,
    requiresCaReview: parameters.length > 0 || legalSources.length > 0,
  };
}

/** JSON-stable structural comparison of parameter values. */
export function sameValue(left: unknown, right: unknown): boolean {
  return canonical(left) === canonical(right);
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
    .join(',')}}`;
}
