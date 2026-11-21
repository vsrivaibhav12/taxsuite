import type { ReturnAdapterContext, ReturnValidator, ValidationResult } from '@taxsuite/tax-engine';
import {
  BusinessRuleSet,
  PRODUCTION_BUSINESS_RULES,
  type BusinessRule,
  type BusinessValidationContext,
} from './business-rules';
import { SchemaReleaseError } from './schema-release';
import {
  Draft04StructuralValidator,
  type PinnedSchemaSource,
  type StructuralValidationResult,
} from './structural-validator';

export interface Draft04ReturnValidatorOptions {
  releases: readonly PinnedSchemaSource[];
  businessRules?: readonly BusinessRule[];
  /** Candidate releases may be exercised offline but never in production paths. */
  allowCandidateReleases?: boolean;
}

/**
 * Two gates, never merged: Draft-04 structural validation against a pinned
 * schema release, then department business rules from their own release.
 */
export class Draft04ReturnValidator implements ReturnValidator {
  private readonly structural = new Map<string, Draft04StructuralValidator>();
  private readonly businessRules: BusinessRuleSet;

  constructor(options: Draft04ReturnValidatorOptions) {
    for (const release of options.releases) {
      this.structural.set(
        release.pin.schemaReleaseId,
        new Draft04StructuralValidator(release, {
          allowCandidate: options.allowCandidateReleases === true,
        }),
      );
    }
    this.businessRules = new BusinessRuleSet(options.businessRules ?? PRODUCTION_BUSINESS_RULES);
  }

  validateStructure(payload: unknown, schemaReleaseId: string): StructuralValidationResult {
    const validator = this.structural.get(schemaReleaseId);
    if (!validator) {
      throw new SchemaReleaseError(
        'RELEASE_NOT_FOUND',
        `No pinned schema release ${schemaReleaseId} is registered`,
      );
    }
    return validator.validate(payload);
  }

  async validateSchema(payload: unknown, schemaReleaseId: string): Promise<ValidationResult> {
    const result = this.validateStructure(payload, schemaReleaseId);
    return { passed: result.passed, issues: result.issues };
  }

  async validateBusinessRules(
    payload: unknown,
    context: ReturnAdapterContext,
  ): Promise<ValidationResult> {
    const businessContext: BusinessValidationContext = {
      formCode: context.input.case.itrFormCode ?? 'UNKNOWN',
      assessmentYear:
        context.input.case.taxPeriod.assessmentYearLabel ?? context.input.case.taxPeriod.periodCode,
      schemaReleaseId: context.schemaReleaseId,
    };
    const result = this.businessRules.run(payload, businessContext);
    return { passed: result.passed, issues: result.issues };
  }

  get businessRuleCount(): number {
    return this.businessRules.size;
  }
}
