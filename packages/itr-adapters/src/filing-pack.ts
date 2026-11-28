import { createHash } from 'node:crypto';
import type { TaxComputationOutput } from '@taxsuite/domain';
import type { ValidationIssue } from '@taxsuite/validation';
import { formatDecimal, parseMoney } from '@taxsuite/tax-engine';
import type { ItrDraftResult } from './itr1-ay2026-27';

/**
 * Filing pack: one reviewable document per return, assembled from an existing computation, the
 * draft package and the validation findings. It decides nothing and edits nothing. The applied
 * regime is the one the engine resolved from the recorded election; the comparison shows what the
 * other regime would cost, but a lower figure never establishes which regime applies (R4).
 *
 * The pack is bound to the payload by its SHA-256 (R13): a changed payload gives a different hash
 * and so a different pack, and an approval of the old hash does not carry over.
 */
export interface FilingPackInput {
  computation: TaxComputationOutput;
  draft: ItrDraftResult;
  /** Structural and business findings for this payload; errors block export, warnings do not. */
  validationIssues: readonly ValidationIssue[];
  /** Mapping paths the draft could not source (gaps the preparer still has to fill). */
  gapPaths: readonly string[];
  generatedAt: string;
  /** Whether the owner has verified the release behind this computation. */
  ownerVerified: boolean;
  /** Hash of the payload as the platform binds approvals to it; defaults to this module's own. */
  payloadSha256?: string;
}

export interface RegimeComparisonRow {
  regimeCode: string;
  applied: boolean;
  totalIncome: string;
  taxBeforeInterest: string;
}

export interface RegimeComparisonReport {
  rows: RegimeComparisonRow[];
  appliedRegimeCode: string;
  /** Applied tax minus the cheapest alternative; positive means the other regime costs less. */
  appliedMinusLowest: string;
  lowestRegimeCode: string;
  note: string;
}

export interface PresumptiveSummaryRow {
  scheme: 'S44AD' | 'S44ADA' | 'S44AE';
  natureOfBusiness: string;
  totalReceipts: string;
  receiptsDigital: string;
  receiptsOther: string;
  presumptiveIncome: string;
  declaredIncome: string;
  /** Declared income above the deemed minimum (s.44AD(2) / 44ADA(2)); negative is not allowed. */
  aboveMinimum: string;
  vehicleCount: number;
}

export interface FilingPack {
  formCode: string;
  assessmentYear: string;
  payloadSha256: string;
  readiness: 'READY_FOR_REVIEW' | 'BLOCKED';
  blockers: string[];
  regimeComparison: RegimeComparisonReport;
  /** One row per presumptive line (ss.44AD, 44ADA, 44AE); empty when the case has none. */
  presumptive: PresumptiveSummaryRow[];
  json: Record<string, unknown>;
  markdown: string;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** SHA-256 of the canonical JSON of the return payload (sorted keys, no whitespace). */
export function payloadSha256(payload: unknown): string {
  return createHash('sha256').update(canonical(payload)).digest('hex');
}

export function buildRegimeComparison(computation: TaxComputationOutput): RegimeComparisonReport {
  const rows: RegimeComparisonRow[] = (computation.regimeComparison ?? []).map((row) => ({
    regimeCode: row.regimeCode,
    applied: row.applied,
    totalIncome: row.totalIncome,
    taxBeforeInterest: row.taxBeforeInterest,
  }));
  const applied = rows.find((row) => row.applied);
  const cents = (value: string): bigint =>
    BigInt(value.replace('.', '').replace('-', '')) * (value.startsWith('-') ? -1n : 1n);
  let lowest = rows[0];
  for (const row of rows) {
    if (lowest && cents(row.taxBeforeInterest) < cents(lowest.taxBeforeInterest)) lowest = row;
  }
  const difference =
    applied && lowest ? cents(applied.taxBeforeInterest) - cents(lowest.taxBeforeInterest) : 0n;
  const abs = difference < 0n ? -difference : difference;
  const text = `${difference < 0n ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
  return {
    rows,
    appliedRegimeCode: applied?.regimeCode ?? '',
    lowestRegimeCode: lowest?.regimeCode ?? '',
    appliedMinusLowest: text,
    note: "The applied regime comes from the recorded election or the default in the law. A lower figure for the other regime is information for the client, not a reason to change the regime; the election is the taxpayer's to make within the rules.",
  };
}

const money = (value: string | undefined): string => value ?? '-';

export function buildPresumptiveSummary(
  computation: TaxComputationOutput,
): PresumptiveSummaryRow[] {
  return (computation.selectedRegimeDetail?.presumptive.lines ?? []).map((line) => {
    const above = parseMoney(line.declaredIncome).minus(parseMoney(line.presumptiveIncome));
    return {
      scheme: line.scheme,
      natureOfBusiness: line.natureOfBusiness,
      totalReceipts: line.totalReceipts,
      receiptsDigital: line.receiptsDigital,
      receiptsOther: line.receiptsOther,
      presumptiveIncome: line.presumptiveIncome,
      declaredIncome: line.declaredIncome,
      aboveMinimum: formatDecimal(above),
      vehicleCount: line.vehicles.length,
    };
  });
}

export function buildFilingPack(input: FilingPackInput): FilingPack {
  const { computation, draft, validationIssues, gapPaths } = input;
  const hash = input.payloadSha256 ?? payloadSha256(draft.payload);
  const errors = validationIssues.filter((issue) => issue.severity === 'ERROR');
  const warnings = validationIssues.filter((issue) => issue.severity === 'WARNING');
  const blockers: string[] = [];
  if (computation.computationMode !== 'FINAL')
    blockers.push('The computation is a preview, not a final run.');
  if (draft.engineeringOnly)
    blockers.push('The draft rests on a preview run or an engineering release.');
  if (gapPaths.length > 0)
    blockers.push(`${gapPaths.length} field(s) have no source and need the preparer.`);
  if (errors.length > 0) blockers.push(`${errors.length} validation error(s) stop the upload.`);
  if (computation.interest.status !== 'COMPUTED') {
    blockers.push(
      `Interest is ${computation.interest.status}; the amount payable is not asserted.`,
    );
  }
  const comparison = buildRegimeComparison(computation);
  const presumptive = buildPresumptiveSummary(computation);
  const readiness = blockers.length === 0 ? 'READY_FOR_REVIEW' : 'BLOCKED';

  const lines: string[] = [];
  lines.push(`# Filing pack: ${draft.formCode}, AY ${draft.assessmentYear}`);
  lines.push('');
  lines.push(`- Payload SHA-256: \`${hash}\``);
  lines.push(`- Rule release: ${computation.ruleRelease.releaseCode}`);
  lines.push(
    `- Computation: ${computation.computationMode}, snapshot ${computation.snapshotId || 'none'}`,
  );
  lines.push(`- Generated: ${input.generatedAt}`);
  lines.push(`- Status: **${readiness}**`);
  lines.push('');
  if (!input.ownerVerified) {
    lines.push(
      '> The rule release behind this pack is owner-unverified. Figures are engineering-derived and are not a verified tax result.',
    );
    lines.push('');
  }
  if (blockers.length > 0) {
    lines.push('## Before this can be reviewed');
    for (const blocker of blockers) lines.push(`- ${blocker}`);
    lines.push('');
  }
  lines.push('## Regime comparison');
  lines.push('');
  lines.push('| Regime | Applied | Total income | Tax before interest |');
  lines.push('| --- | --- | --- | --- |');
  for (const row of comparison.rows) {
    lines.push(
      `| ${row.regimeCode} | ${row.applied ? 'Yes' : 'No'} | ${row.totalIncome} | ${row.taxBeforeInterest} |`,
    );
  }
  lines.push('');
  if (comparison.rows.length > 1) {
    lines.push(
      comparison.appliedRegimeCode === comparison.lowestRegimeCode
        ? `${comparison.appliedRegimeCode} is applied and also costs the least.`
        : `${comparison.appliedRegimeCode} is applied; ${comparison.lowestRegimeCode} would cost ${comparison.appliedMinusLowest} less.`,
    );
    lines.push('');
  }
  lines.push(comparison.note);
  lines.push('');
  if (presumptive.length > 0) {
    lines.push('## Presumptive income');
    lines.push('');
    lines.push(
      '| Scheme | Business | Receipts | Digital | Other | Deemed minimum | Declared | Above minimum |',
    );
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const row of presumptive) {
      lines.push(
        `| ${row.scheme} | ${row.natureOfBusiness} | ${row.totalReceipts} | ${row.receiptsDigital} | ${row.receiptsOther} | ${row.presumptiveIncome} | ${row.declaredIncome} | ${row.aboveMinimum} |`,
      );
    }
    lines.push('');
    lines.push(
      'Declared income below the deemed minimum takes the case out of the presumptive scheme (books and audit rules apply). The limits and rates come from the rule release (owner-unverified).',
    );
    lines.push('');
  }
  lines.push('## Computation summary');
  lines.push('');
  lines.push('| Line | Amount |');
  lines.push('| --- | --- |');
  for (const [head, amount] of Object.entries(computation.incomeByHead)) {
    lines.push(`| Income: ${head} | ${amount} |`);
  }
  lines.push(`| Gross total income | ${computation.grossTotalIncome} |`);
  lines.push(`| Chapter VI-A deductions allowed | ${computation.deductionsAllowed} |`);
  lines.push(`| Total income | ${computation.totalIncome} |`);
  lines.push(`| Tax at normal rates | ${computation.normalRateTax} |`);
  lines.push(`| Tax at special rates | ${computation.specialRateTax} |`);
  lines.push(`| Rebate | ${computation.rebate} |`);
  lines.push(`| Surcharge | ${computation.surcharge} |`);
  lines.push(`| Cess | ${computation.cess} |`);
  lines.push(
    `| Interest | ${computation.interest.status === 'COMPUTED' ? money(computation.interest.total) : computation.interest.status} |`,
  );
  lines.push(`| Tax credits allowed | ${money(computation.taxCreditsAllowed)} |`);
  lines.push(`| Net payable (refund if negative) | ${money(computation.netPayableOrRefund)} |`);
  lines.push('');
  lines.push('## Validation');
  lines.push('');
  lines.push(`${errors.length} error(s) and ${warnings.length} warning(s).`);
  for (const issue of [...errors, ...warnings]) {
    lines.push(`- ${issue.severity} ${issue.code} at ${issue.path ?? '/'}: ${issue.message}`);
  }
  lines.push('');
  if (gapPaths.length > 0) {
    lines.push('## Fields without a source');
    for (const gap of gapPaths) lines.push(`- ${gap}`);
    lines.push('');
  }
  lines.push('## Warnings from the computation');
  if (computation.warnings.length === 0) lines.push('None.');
  for (const warning of computation.warnings)
    lines.push(`- ${warning.severity} ${warning.code}: ${warning.message}`);
  lines.push('');
  lines.push(`## Trace (${computation.trace.length} lines)`);
  lines.push('');
  lines.push('| # | Line | Amount | Provision | Method |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const step of computation.trace) {
    lines.push(
      `| ${step.sequence} | ${step.lineCode} | ${step.amount ?? ''} | ${step.legalProvision ?? ''} | ${(step.method ?? '').replace(/\|/g, '/')} |`,
    );
  }
  lines.push('');
  lines.push(
    'Filing remains manual: export the JSON, check it in the official utility and submit on the portal (R11, R14).',
  );

  return {
    formCode: draft.formCode,
    assessmentYear: draft.assessmentYear,
    payloadSha256: hash,
    readiness,
    blockers,
    regimeComparison: comparison,
    presumptive,
    json: {
      formCode: draft.formCode,
      assessmentYear: draft.assessmentYear,
      payloadSha256: hash,
      ruleRelease: computation.ruleRelease.releaseCode,
      computationMode: computation.computationMode,
      generatedAt: input.generatedAt,
      ownerVerified: input.ownerVerified,
      readiness,
      blockers,
      regimeComparison: comparison,
      presumptive,
      validation: { errors: errors.length, warnings: warnings.length },
      gapCount: gapPaths.length,
    },
    markdown: `${lines.join('\n')}\n`,
  };
}
