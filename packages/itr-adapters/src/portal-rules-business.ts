import type {
  BusinessRule,
  BusinessValidationContext,
  ValidationIssue,
} from '@taxsuite/validation';
import { checkPortalRules, type PortalRuleViolation } from './portal-rules';

export interface PortalValidationRelease {
  /** Pin ID used in schema-release and business-rule release references. */
  releaseId: string;
  formCode: 'ITR-1' | 'ITR-4';
  /** Document title as archived. */
  sourceTitle: string;
  /** Version stamped on the document. */
  sourceVersion: string;
  /** Official URL where the document was published. */
  sourceUrl: string;
  /** Retrieval / archive date (YYYY-MM-DD). */
  retrievedOn: string;
  /** SHA-256 of the archived PDF bytes; empty until CA-approved archiving is complete. */
  sourceSha256: string;
  /** Assumption references that cover unverified mappings. */
  assumptionRefs: readonly string[];
}

export const ITR1_VALIDATION_RULES_RELEASE: PortalValidationRelease = Object.freeze({
  releaseId: 'ITR-1-VALIDATION-AY2026-27-V1.0-CANDIDATE',
  formCode: 'ITR-1',
  sourceTitle: 'ITR 1 - Validation Rules for AY 2026-27',
  sourceVersion: '1.0',
  sourceUrl:
    'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-06/ITR_1_Validation_Rules_AY_2026_27.pdf',
  retrievedOn: '2026-06-15',
  sourceSha256: '',
  assumptionRefs: ['A-019', 'A-020', 'A-021'],
});

export const ITR4_VALIDATION_RULES_RELEASE: PortalValidationRelease = Object.freeze({
  releaseId: 'ITR-4-VALIDATION-AY2026-27-V1.0-CANDIDATE',
  formCode: 'ITR-4',
  sourceTitle: 'ITR 4 - Validation Rules for AY 2026-27',
  sourceVersion: '1.0',
  sourceUrl:
    'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-07/ITR_4_Validation_Rules_AY_2026_27.pdf',
  retrievedOn: '2026-06-15',
  sourceSha256: '',
  assumptionRefs: ['A-019', 'A-020', 'A-021'],
});

function mapViolation(
  release: PortalValidationRelease,
  violation: PortalRuleViolation,
): ValidationIssue {
  return {
    code: `PORTAL_RULE_${violation.rule}`,
    path: violation.pointer,
    message: violation.message,
    severity: 'ERROR',
    source: `${release.releaseId}:${release.sourceVersion}`,
  };
}

/**
 * Department validation rules for ITR-1 and ITR-4 AY 2026-27, expressed as the
 * validation package's `BusinessRule` interface. The rules are candidate-only:
 * the source PDFs are referenced but their SHA-256 is empty and the mapping is
 * owner-unverified (assumptions A-019/A-020/A-021).
 */
export const PORTAL_ARITHMETIC_BUSINESS_RULE: BusinessRule = Object.freeze({
  code: 'PORTAL_ARITHMETIC_AY2026_27',
  description:
    'Category A arithmetic and limit checks from the ITR-1/ITR-4 AY 2026-27 validation rules',
  evaluate(payload: unknown, context: BusinessValidationContext): ValidationIssue[] {
    const violations = checkPortalRules(payload, { tolerance: 0 });
    const release =
      context.formCode === 'ITR-4' ? ITR4_VALIDATION_RULES_RELEASE : ITR1_VALIDATION_RULES_RELEASE;
    return violations.map((violation) => mapViolation(release, violation));
  },
});

/**
 * Convenience rule set containing the single portal arithmetic rule. Callers that
 * want finer-grained rules (one per serial) can split `PORTAL_ARITHMETIC_BUSINESS_RULE`
 * once the CA-approved catalogue is available.
 */
export const PORTAL_BUSINESS_RULES: readonly BusinessRule[] = Object.freeze([
  PORTAL_ARITHMETIC_BUSINESS_RULE,
]);
