import type { ValidationIssue } from '@taxsuite/tax-engine';

/**
 * Department business validation (the rules in the official validation PDF)
 * is a separate, independently versioned contract from the JSON schema
 * (ADR-027). Structural validity never implies business validity.
 */
export interface BusinessValidationContext {
  formCode: string;
  assessmentYear: string;
  schemaReleaseId: string;
  validationReleaseVersion?: string;
}

export interface BusinessRule {
  readonly code: string;
  readonly description: string;
  evaluate(payload: unknown, context: BusinessValidationContext): ValidationIssue[];
}

export interface BusinessValidationResult {
  passed: boolean;
  issues: ValidationIssue[];
  appliedRuleCodes: string[];
}

export class BusinessRuleError extends Error {
  constructor(
    readonly code: 'DUPLICATE_RULE' | 'INVALID_RULE',
    message: string,
  ) {
    super(message);
    this.name = 'BusinessRuleError';
  }
}

export class BusinessRuleSet {
  private readonly rules: readonly BusinessRule[];

  constructor(rules: readonly BusinessRule[] = []) {
    const codes = new Set<string>();
    for (const rule of rules) {
      if (!/^[A-Z][A-Z0-9_.-]{2,}$/.test(rule.code) || !rule.description) {
        throw new BusinessRuleError(
          'INVALID_RULE',
          'Business rules need an uppercase code and description',
        );
      }
      if (codes.has(rule.code)) {
        throw new BusinessRuleError('DUPLICATE_RULE', `Duplicate business rule code ${rule.code}`);
      }
      codes.add(rule.code);
    }
    this.rules = Object.freeze([...rules]);
  }

  get size(): number {
    return this.rules.length;
  }

  run(payload: unknown, context: BusinessValidationContext): BusinessValidationResult {
    const issues: ValidationIssue[] = [];
    for (const rule of this.rules) {
      for (const issue of rule.evaluate(payload, context)) {
        issues.push({ ...issue, source: issue.source ?? `BUSINESS_RULE:${rule.code}` });
      }
    }
    return {
      passed: issues.every((issue) => issue.severity !== 'ERROR'),
      issues,
      appliedRuleCodes: this.rules.map((rule) => rule.code),
    };
  }
}

/** Empty until a CA-approved validation release is pinned. */
export const PRODUCTION_BUSINESS_RULES: readonly BusinessRule[] = Object.freeze([]);
