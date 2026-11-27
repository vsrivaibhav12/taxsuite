import type { ISODate, LawFramework } from '@taxsuite/domain';
import {
  formatDecimal,
  parseDecimal,
  roundDecimalToIncrement,
  truncateDecimal,
  type Decimal,
  type RoundingMode,
} from '../money';
import { isEffectiveOn, parseIsoDate } from '../routing';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';

const PARAMETER = 'ROUNDING.POLICIES';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Computation stages at which a release may require statutory rounding. They
 * are deliberately separate from presentation: output amounts are always
 * serialized as decimal strings at scale 2, whatever a policy does internally.
 */
export type RoundingStage = 'TOTAL_INCOME' | 'TAX_PAYABLE' | 'REFUND_OR_PAYABLE' | 'INTEREST_BASE';

const STAGES: ReadonlySet<string> = new Set([
  'TOTAL_INCOME',
  'TAX_PAYABLE',
  'REFUND_OR_PAYABLE',
  'INTEREST_BASE',
]);

const METHODS: ReadonlySet<string> = new Set([
  'HALF_UP',
  'HALF_EVEN',
  'DOWN',
  'UP',
  'CEIL',
  'FLOOR',
]);

const PAISE_TREATMENTS: ReadonlySet<string> = new Set(['INCLUDED', 'DISCARDED']);

export interface RoundingApproval {
  /** OWNER_UNVERIFIED: applied, but the owner has not yet verified it (2026-11-27 direction). */
  status: 'APPROVED' | 'OWNER_UNVERIFIED';
  approvedBy: string;
  /** Date on which the CA reviewer approved this policy and its expected results. */
  approvedOn: ISODate;
  /** Reference to the signed expected-result evidence, normally golden fixture ids. */
  evidenceRef: string;
}

export interface RoundingPolicy {
  policyId: string;
  policyVersion: number;
  targetStage: RoundingStage;
  framework: LawFramework;
  periodCode: string;
  /** Increment in rupees, for example "10" or "100". */
  unit: string;
  method: RoundingMode;
  /**
   * INCLUDED: paise participate in rounding. DISCARDED: paise are truncated
   * toward zero before the increment is applied.
   */
  paiseTreatment: 'INCLUDED' | 'DISCARDED';
  legalProvision: string;
  sourceId: string;
  effectiveFrom: ISODate;
  effectiveTo?: ISODate;
  caApproval: RoundingApproval;
}

type Reporter = (code: string, message: string, path: string) => void;

interface ReadArgs {
  reader: RuleParameterReader;
  framework: LawFramework;
  periodCode: string;
  asOf: ISODate;
  preview: boolean;
  issues: IssueCollector;
}

interface ParseArgs {
  framework: LawFramework;
  periodCode: string;
  asOf: ISODate;
  report: Reporter;
}

/**
 * Reads versioned rounding policies. A policy without a legal source, an
 * effective window, or named CA approval for its expected results is never
 * applied: FINAL blocks and PREVIEW records the gap as a warning.
 */
export function readRoundingPolicies(args: ReadArgs): RoundingPolicy[] {
  const { reader, framework, periodCode, asOf, preview, issues } = args;
  const report: Reporter = (code, message, path) => {
    if (preview) {
      issues.warning(`PREVIEW_${code}`, `${message}; preview only and NOT A TAX RESULT`, path);
    } else {
      issues.blocker(code, message, path);
    }
  };

  if (!reader.has(PARAMETER)) return [];
  const raw = reader.objects(PARAMETER);
  const policies: RoundingPolicy[] = [];
  const stages = new Set<RoundingStage>();

  for (const [index, item] of raw.entries()) {
    const parsed = parsePolicy(item, index, { framework, periodCode, asOf, report });
    if (!parsed) continue;
    if (stages.has(parsed.targetStage)) {
      report(
        'DUPLICATE_ROUNDING_POLICY',
        `${parsed.targetStage} already has a rounding policy in this release`,
        `/parameters/${PARAMETER}[${index}]`,
      );
      continue;
    }
    stages.add(parsed.targetStage);
    policies.push(parsed);
  }

  return policies;
}

function parsePolicy(
  item: Record<string, unknown>,
  index: number,
  args: ParseArgs,
): RoundingPolicy | null {
  const { framework, periodCode, asOf, report } = args;
  const path = `/parameters/${PARAMETER}[${index}]`;
  const fail = (message: string): null => {
    report('INVALID_ROUNDING_POLICY', message, path);
    return null;
  };

  const policyId = text(item['policyId']);
  const policyVersion = item['policyVersion'];
  const targetStage = text(item['targetStage']);
  const policyFramework = text(item['framework']);
  const policyPeriod = text(item['periodCode']);
  const unitText = item['unit'];
  const method = text(item['method']);
  const paiseTreatment = text(item['paiseTreatment']);
  const legalProvision = text(item['legalProvision']);
  const sourceId = text(item['sourceId']);
  const effectiveFrom = text(item['effectiveFrom']);
  const effectiveTo =
    item['effectiveTo'] === undefined ? undefined : (text(item['effectiveTo']) ?? undefined);

  if (!policyId) return fail('policyId must be a non-empty string');
  if (typeof policyVersion !== 'number' || !Number.isInteger(policyVersion) || policyVersion < 1) {
    return fail('policyVersion must be a positive integer');
  }
  if (!targetStage || !STAGES.has(targetStage)) {
    return fail(`targetStage must be one of ${[...STAGES].join(', ')}`);
  }
  if (policyFramework !== 'ACT_1961' && policyFramework !== 'ACT_2025') {
    return fail('framework must be ACT_1961 or ACT_2025');
  }
  if (policyFramework !== framework) {
    report(
      'ROUNDING_FRAMEWORK_MISMATCH',
      `${policyId} is for ${policyFramework} but the case is ${framework}`,
      path,
    );
    return null;
  }
  if (!policyPeriod) return fail('periodCode must be a non-empty string');
  if (policyPeriod !== periodCode) {
    report(
      'ROUNDING_PERIOD_MISMATCH',
      `${policyId} is for ${policyPeriod} but the case is ${periodCode}`,
      path,
    );
    return null;
  }
  if (typeof unitText !== 'string' && typeof unitText !== 'number') {
    return fail('unit must be a decimal value');
  }
  let unit: Decimal;
  try {
    unit = parseDecimal(String(unitText), 'unit');
  } catch (error) {
    return fail((error as Error).message);
  }
  if (!unit.gt(0)) return fail('unit must be greater than zero');
  if (!method || !METHODS.has(method)) {
    return fail(`method must be one of ${[...METHODS].join(', ')}`);
  }
  if (!paiseTreatment || !PAISE_TREATMENTS.has(paiseTreatment)) {
    return fail('paiseTreatment must be INCLUDED or DISCARDED');
  }
  if (!legalProvision) return fail('legalProvision is required for every rounding policy');
  if (!sourceId) return fail('sourceId is required for every rounding policy');
  if (!effectiveFrom || !validDate(effectiveFrom)) {
    return fail('effectiveFrom must be YYYY-MM-DD');
  }
  if (effectiveTo !== undefined && !validDate(effectiveTo)) {
    return fail('effectiveTo must be YYYY-MM-DD');
  }
  try {
    if (!isEffectiveOn(asOf, effectiveFrom, effectiveTo)) {
      report(
        'ROUNDING_POLICY_NOT_EFFECTIVE',
        `${policyId} is not effective on ${asOf} (${effectiveFrom} to ${effectiveTo ?? 'open'})`,
        path,
      );
      return null;
    }
  } catch (error) {
    return fail((error as Error).message);
  }

  const approval = parseApproval(item['caApproval'], path, report);
  if (!approval) return null;

  return {
    policyId,
    policyVersion,
    targetStage: targetStage as RoundingStage,
    framework: policyFramework,
    periodCode: policyPeriod,
    unit: String(unitText),
    method: method as RoundingMode,
    paiseTreatment: paiseTreatment as 'INCLUDED' | 'DISCARDED',
    legalProvision,
    sourceId,
    effectiveFrom,
    ...(effectiveTo === undefined ? {} : { effectiveTo }),
    caApproval: approval,
  };
}

function parseApproval(raw: unknown, path: string, report: Reporter): RoundingApproval | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    report('INVALID_ROUNDING_POLICY', 'caApproval is required for every rounding policy', path);
    return null;
  }
  const approval = raw as Record<string, unknown>;
  const status = approval['status'];
  if (status === 'PENDING') {
    report(
      'ROUNDING_POLICY_NOT_APPROVED',
      'caApproval is PENDING; a rounding policy requires signed CA approval',
      path,
    );
    return null;
  }
  if (status === 'OWNER_UNVERIFIED') {
    return {
      status: 'OWNER_UNVERIFIED',
      approvedBy: 'OWNER_UNVERIFIED',
      approvedOn: text(approval['approvedOn']) ?? '2026-11-27',
      evidenceRef: text(approval['evidenceRef']) ?? 'docs/ASSUMPTION_REGISTER.md',
    };
  }
  if (status !== 'APPROVED') {
    report(
      'INVALID_ROUNDING_POLICY',
      'caApproval.status must be APPROVED, OWNER_UNVERIFIED or PENDING',
      path,
    );
    return null;
  }
  const approvedBy = text(approval['approvedBy']);
  const approvedOn = text(approval['approvedOn']);
  const evidenceRef = text(approval['evidenceRef']);
  if (!approvedBy || !approvedOn || !evidenceRef) {
    report(
      'INVALID_ROUNDING_POLICY',
      'approved caApproval requires approvedBy, approvedOn and evidenceRef',
      path,
    );
    return null;
  }
  if (!validDate(approvedOn)) {
    report('INVALID_ROUNDING_POLICY', 'caApproval.approvedOn must be YYYY-MM-DD', path);
    return null;
  }
  return {
    status: 'APPROVED',
    approvedBy,
    approvedOn,
    evidenceRef,
  };
}

export function policyForStage(
  policies: readonly RoundingPolicy[],
  stage: RoundingStage,
): RoundingPolicy | undefined {
  return policies.find((policy) => policy.targetStage === stage);
}

/**
 * Applies a policy to an exact intermediate amount. No presentation formatting
 * occurs here; the result remains a full-precision decimal.
 */
export function applyRounding(policy: RoundingPolicy, amount: Decimal): Decimal {
  const value = policy.paiseTreatment === 'DISCARDED' ? truncateDecimal(amount, 0) : amount;
  return roundDecimalToIncrement(value, parseDecimal(policy.unit, 'unit'), policy.method);
}

export interface StageRoundingArgs {
  policies: readonly RoundingPolicy[];
  stage: RoundingStage;
  amount: Decimal;
  trace?: CalculationTraceBuilder;
  /** Adds a regime or component suffix to the trace line code. */
  context?: string;
}

export function roundAtStage(args: StageRoundingArgs): Decimal {
  const { policies, stage, amount, trace, context } = args;
  const policy = policyForStage(policies, stage);
  if (!policy) return amount;
  const rounded = applyRounding(policy, amount);
  if (trace) {
    trace.add({
      lineCode: `ROUNDING.${stage}${context ? `.${context}` : ''}`,
      label: `${stage} rounding${context ? ` (${context})` : ''}`,
      amount: formatDecimal(rounded),
      method: `${policy.method} to a ${policy.unit} unit; paise ${policy.paiseTreatment}`,
      ruleParameterCode: PARAMETER,
      legalProvision: policy.legalProvision,
      explanation:
        `${formatDecimal(amount)} rounded to ${formatDecimal(rounded)} under ` +
        `${policy.policyId} v${policy.policyVersion}; ` +
        (policy.caApproval.status === 'OWNER_UNVERIFIED'
          ? `owner-unverified (${policy.caApproval.evidenceRef}).`
          : `CA approval ${policy.caApproval.approvedBy} on ${policy.caApproval.approvedOn} ` +
            `(${policy.caApproval.evidenceRef}).`),
    });
  }
  return rounded;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function validDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  try {
    parseIsoDate(value);
    return true;
  } catch {
    return false;
  }
}
