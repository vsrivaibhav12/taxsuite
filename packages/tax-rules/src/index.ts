import type { LawFramework, TaxPeriod } from '@taxsuite/domain';
import type { RuleBundle } from '@taxsuite/tax-engine';

/** Resolves the single approved rule release for a period. Implemented in RULE-001. */
export interface RuleReleaseResolver {
  resolveApproved(framework: LawFramework, taxPeriod: TaxPeriod): Promise<RuleBundle>;
}

export { validateRuleMetadata } from './rule-metadata.js';
export type { FormSource, LegalSource, RuleMetadata, RuleMetadataIssue } from './rule-metadata.js';
export { assertRuleRelease, releaseCovers, validateRuleRelease } from './release-validation.js';
export type { ReleaseIssue, ReleaseValidationContext, RuleRelease } from './release-validation.js';
export { compareReleases, sameValue } from './versioning.js';
export type {
  ParameterChange,
  ParameterChangeKind,
  ReleaseComparison,
  SourceChange,
} from './versioning.js';
export { sourceManifestHash, toEffectiveRelease, toRuleBundle } from './release-bundle.js';
export type { RuleBundle };
