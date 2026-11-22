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

export interface TaxEngineRequest {
  input: TaxCaseInput;
  rules: RuleBundle;
  engineVersion: string;
  /**
   * Supplied by the caller so calculation functions never read the clock.
   * It is also the date used to test parameter effectiveness.
   */
  computedAt: ISODateTime;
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
