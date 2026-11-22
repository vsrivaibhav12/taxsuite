import type { ISODate } from '@taxsuite/domain';
import { isEffectiveOn } from '../routing';
import type { RuleBundle, RuleParameterSource } from '../interfaces';
import type { IssueCollector } from './blockers';

const DECIMAL = /^-?\d+(\.\d+)?$/;

/**
 * Reads effective-dated parameters from an approved release. Every read checks
 * that the parameter is effective on the computation date and that a citation
 * exists; a value without a provision and source cannot enter a trace.
 */
export class RuleParameterReader {
  constructor(
    private readonly bundle: RuleBundle,
    private readonly asOf: ISODate,
    private readonly issues: IssueCollector,
  ) {}

  citation(code: string): RuleParameterSource | undefined {
    return this.bundle.parameterSources?.[code];
  }

  has(code: string): boolean {
    return code in this.bundle.parameters;
  }

  decimal(code: string): string {
    const value = this.lookup(code);
    if (value === undefined) return '0';
    if (typeof value !== 'string' || !DECIMAL.test(value)) {
      this.issues.blocker(
        'INVALID_RULE_PARAMETER',
        `${code} must be a plain decimal string, got ${JSON.stringify(value)}`,
        `/parameters/${code}`,
      );
      return '0';
    }
    return value;
  }

  decimalOrNull(code: string): string | null {
    return this.lookup(code) === undefined ? null : this.decimal(code);
  }

  boolean(code: string, fallback: boolean): boolean {
    const value = this.lookup(code);
    if (value === undefined) return fallback;
    if (typeof value !== 'boolean') {
      this.issues.blocker(
        'INVALID_RULE_PARAMETER',
        `${code} must be true or false, got ${JSON.stringify(value)}`,
        `/parameters/${code}`,
      );
      return fallback;
    }
    return value;
  }

  string(code: string): string {
    const value = this.lookup(code);
    if (value === undefined) return '';
    if (typeof value !== 'string' || value.trim() === '') {
      this.issues.blocker(
        'INVALID_RULE_PARAMETER',
        `${code} must be a non-empty string`,
        `/parameters/${code}`,
      );
      return '';
    }
    return value;
  }

  stringList(code: string): string[] {
    const value = this.lookup(code);
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
      this.issues.blocker(
        'INVALID_RULE_PARAMETER',
        `${code} must be an array of strings`,
        `/parameters/${code}`,
      );
      return [];
    }
    return value as string[];
  }

  objects(code: string): Array<Record<string, unknown>> {
    const value = this.lookup(code);
    if (value === undefined) return [];
    if (
      !Array.isArray(value) ||
      value.some((item) => item === null || typeof item !== 'object' || Array.isArray(item))
    ) {
      this.issues.blocker(
        'INVALID_RULE_PARAMETER',
        `${code} must be an array of objects`,
        `/parameters/${code}`,
      );
      return [];
    }
    return value as Array<Record<string, unknown>>;
  }

  /** Missing parameters are blockers; a release is either complete or unusable. */
  private lookup(code: string): unknown {
    if (!(code in this.bundle.parameters)) {
      this.issues.blocker(
        'MISSING_RULE_PARAMETER',
        `release ${this.bundle.release.releaseCode} does not define ${code}`,
        `/parameters/${code}`,
      );
      return undefined;
    }
    const citation = this.bundle.parameterSources?.[code];
    if (!citation) {
      this.issues.blocker(
        'UNSOURCED_RULE_PARAMETER',
        `${code} has no legal citation, so it cannot be traced`,
        `/parameters/${code}`,
      );
      return undefined;
    }
    if (!isEffectiveOn(this.asOf, citation.effectiveFrom, citation.effectiveTo)) {
      this.issues.blocker(
        'PARAMETER_NOT_EFFECTIVE',
        `${code} is not effective on ${this.asOf} (${citation.effectiveFrom} to ${citation.effectiveTo ?? 'open'})`,
        `/parameters/${code}`,
      );
      return undefined;
    }
    return this.bundle.parameters[code];
  }
}
