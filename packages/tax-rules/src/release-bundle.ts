import { createHash } from 'node:crypto';
import type { UUID } from '@taxsuite/domain';
import type { EffectiveRuleRelease, RuleBundle } from '@taxsuite/tax-engine';
import type { RuleRelease } from './release-validation.js';

/**
 * Converts an approved release file into the engine contract. The parameter
 * values and their citations travel together, so a trace line can name the
 * provision and source of every number the engine used.
 */
export function toRuleBundle(release: RuleRelease, releaseId: UUID): RuleBundle {
  const parameters: Record<string, unknown> = {};
  const parameterSources: Record<
    string,
    {
      legalProvision: string;
      ruleReference?: string;
      sourceId: string;
      effectiveFrom: string;
      effectiveTo?: string;
      description: string;
    }
  > = {};

  for (const [code, parameter] of Object.entries(release.parameters)) {
    parameters[code] = parameter.value;
    parameterSources[code] = {
      legalProvision: parameter.legal_provision,
      ruleReference: parameter.rule_reference ?? undefined,
      sourceId: parameter.source_id,
      effectiveFrom: parameter.effective_from,
      effectiveTo: parameter.effective_to ?? undefined,
      description: parameter.description,
    };
  }

  return {
    release: {
      id: releaseId,
      releaseCode: release.release_code,
      framework: release.framework,
      engineCompatibility: release.engine_compatibility,
      sourceManifestHash: sourceManifestHash(release),
      status:
        release.status === 'RELEASED'
          ? 'RELEASED'
          : release.status === 'APPROVED'
            ? 'APPROVED'
            : undefined,
    },
    parameters,
    parameterSources,
    sourceReferences: release.legal_sources.map((source) => ({
      title: `${source.instrument} ${source.provision}`,
      url: source.source_url ?? undefined,
      legalProvision: source.provision,
      effectiveFrom: source.effective_from,
      effectiveTo: source.effective_to ?? undefined,
    })),
  };
}

/** Maps a release to the routing contract so one selector serves both files and API data. */
export function toEffectiveRelease(release: RuleRelease): EffectiveRuleRelease {
  return {
    id: release.release_id,
    releaseCode: release.release_code,
    framework: release.framework,
    engineCompatibility: release.engine_compatibility,
    sourceManifestHash: sourceManifestHash(release),
    periodCode: release.period_code,
    effectiveFrom: release.effective_from,
    effectiveTo: release.effective_to ?? undefined,
    status: release.status,
  };
}

/**
 * Fingerprints the cited source bytes. The hash is recorded in the output so a
 * computation proves which source set produced it.
 */
export function sourceManifestHash(release: RuleRelease): string {
  const lines = release.legal_sources
    .map((source) => `${source.source_id}:${source.provision}:${source.source_sha256}`)
    .sort();
  return createHash('sha256').update(lines.join('\n'), 'utf8').digest('hex');
}
