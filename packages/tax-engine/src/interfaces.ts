import type {
  ISODateTime,
  TaxCaseInput,
  TaxComputationOutput,
  RuleReleaseRef,
  UUID,
} from '@taxsuite/domain';

/** A validated, immutable collection of effective-dated parameters and source references. */
export interface RuleBundle {
  release: RuleReleaseRef;
  parameters: Readonly<Record<string, unknown>>;
  /** Citation for each parameter; the engine refuses to trace a value without one. */
  parameterSources?: Readonly<Record<string, RuleParameterSource>>;
  sourceReferences: ReadonlyArray<{
    title: string;
    url?: string;
    legalProvision?: string;
    effectiveFrom: string;
    effectiveTo?: string;
  }>;
}

export interface RuleParameterSource {
  legalProvision: string;
  ruleReference?: string;
  sourceId: string;
  effectiveFrom: string;
  effectiveTo?: string;
  description: string;
}

/**
 * FINAL requires a confirmed case, a confirmed immutable snapshot and only
 * confirmed computation inputs. PREVIEW accepts provisional inputs but its
 * output is labelled `NOT A TAX RESULT` and is never approvable as a return.
 */
export type ComputationMode = 'FINAL' | 'PREVIEW';

export interface InputSnapshotRef {
  id: UUID;
  /** SHA-256 of the canonical frozen snapshot payload, lowercase hex. */
  sha256: string;
  /** True only when the snapshot was frozen from confirmed inputs. */
  confirmed: boolean;
}

export interface TaxEngineRequest {
  input: TaxCaseInput;
  rules: RuleBundle;
  engineVersion: string;
  /**
   * Supplied by the caller so calculation functions never read the clock.
   * It is also the date used to test parameter effectiveness.
   */
  computedAt: ISODateTime;
  mode: ComputationMode;
  snapshot: InputSnapshotRef;
}

/** Pure deterministic function: no database, network, clock or mutable global state. */
export type ComputeTaxCase = (request: TaxEngineRequest) => TaxComputationOutput;

export interface ReturnAdapterContext {
  input: TaxCaseInput;
  computation: TaxComputationOutput;
  schemaReleaseId: UUID;
  adapterVersion: string;
}

export interface ReturnAdapter {
  formCode: string;
  framework: 'ACT_1961' | 'ACT_2025';
  taxPeriodCode: string;
  adapterVersion: string;
  mapToPayload(context: ReturnAdapterContext): unknown;
}

export interface ReturnValidator {
  validateSchema(payload: unknown, schemaReleaseId: UUID): Promise<ValidationResult>;
  validateBusinessRules(payload: unknown, context: ReturnAdapterContext): Promise<ValidationResult>;
}

export interface ValidationIssue {
  code: string;
  path?: string;
  message: string;
  severity: 'ERROR' | 'WARNING';
  source?: string;
  /** Schema keyword that failed (for example `required`, `type`, `pattern`), when known. */
  keyword?: string;
  /** For a `required` failure: the property the instance lacks. */
  missingProperty?: string;
}

export interface ValidationResult {
  passed: boolean;
  issues: ValidationIssue[];
}

export interface CalculationPersistence {
  persistCalculation(args: {
    caseId: UUID;
    ruleReleaseId: UUID;
    engineVersion: string;
    inputSnapshot: TaxCaseInput;
    output: TaxComputationOutput;
  }): Promise<{ calculationRunId: UUID; inputSha256: string; outputSha256: string }>;
}
