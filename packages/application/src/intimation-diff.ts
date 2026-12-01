import type { TaxComputationOutput } from '@taxsuite/domain';
import type { IntimationProposal } from './intimation-parse';

/**
 * Compares a section 143(1) intimation proposal with the figures of a frozen return
 * package's computation, and drafts a section 154 working note for a preparer.
 *
 * Pure and deterministic. The note is plain text to edit; this module cannot send or
 * submit anything (R11/R14).
 *
 * ASSUMPTION_OWNER_UNVERIFIED: the mapping of intimation rows to engine figures below
 * (for example "Tax on total income" = normal-rate tax + special-rate tax, and the sign
 * convention that a negative netPayableOrRefund is a refund) is engineering-derived and
 * has not been confirmed against a real intimation.
 */

export type DiffStatus = 'MATCH' | 'MISMATCH' | 'NOT_COMPARABLE';

export interface IntimationDiffLine {
  code: string;
  label: string;
  /** "As per return" figure on the intimation. */
  intimationFiled: string | null;
  /** Department's figure on the intimation. */
  intimationComputed: string | null;
  /** The frozen package's computed figure, null when the engine did not publish one. */
  frozen: string | null;
  status: DiffStatus;
  /** intimationComputed - frozen, when both exist. */
  delta: string | null;
  /** The intimation's "as per return" column disagrees with the frozen package. */
  returnFigureDiffers: boolean;
  snippet: string;
  note: string | null;
}

export interface IntimationDiff {
  comparable: boolean;
  /** Why no comparison was made (not 143(1), no frozen package, ...). */
  reason: string | null;
  lines: IntimationDiffLine[];
  /** True only when at least one line compared, every compared line matched, and the demand/refund agrees. */
  cleanMatch: boolean;
  mismatchCount: number;
  notComparableCount: number;
}

type Paise = bigint;

function toPaise(value: string): Paise | null {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = BigInt(`${match[2]}${(match[3] ?? '').padEnd(2, '0')}`);
  return match[1] === '-' ? -cents : cents;
}

function fromPaise(value: Paise): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const text = abs.toString().padStart(3, '0');
  return `${negative ? '-' : ''}${text.slice(0, -2)}.${text.slice(-2)}`;
}

function sum(values: Array<string | undefined>): string | null {
  let total = 0n;
  for (const value of values) {
    if (value === undefined) return null;
    const paise = toPaise(value);
    if (paise === null) return null;
    total += paise;
  }
  return fromPaise(total);
}

function componentAmount(output: TaxComputationOutput, needle: string): string | null {
  const component = output.interest.components.find(
    (entry) =>
      (entry.code.toUpperCase().includes(needle) ||
        (entry.legalProvision ?? '').toUpperCase().includes(needle)) &&
      entry.amount !== undefined,
  );
  return component?.amount ?? null;
}

/** The frozen run's figures keyed by the codes the parser emits. Absent figures are null, never zero. */
export function frozenFiguresOf(output: TaxComputationOutput): Record<string, string | null> {
  return {
    GROSS_TOTAL_INCOME: output.grossTotalIncome,
    DEDUCTIONS_VI_A: output.deductionsAllowed,
    TOTAL_INCOME: output.totalIncome,
    TAX_ON_TOTAL_INCOME: sum([output.normalRateTax, output.specialRateTax]),
    REBATE: output.rebate,
    SURCHARGE: output.surcharge,
    CESS: output.cess,
    INTEREST_234A: componentAmount(output, '234A'),
    INTEREST_234B: componentAmount(output, '234B'),
    INTEREST_234C: componentAmount(output, '234C'),
    FEE_234F: componentAmount(output, '234F'),
    TOTAL_TAX_INTEREST_FEE: output.grossTaxLiability ?? null,
    TAXES_PAID: output.taxCreditsAllowed ?? null,
    NET_PAYABLE_OR_REFUND: output.netPayableOrRefund ?? null,
  };
}

export function diffIntimation(
  proposal: IntimationProposal,
  output: TaxComputationOutput | null,
): IntimationDiff {
  const empty = (reason: string): IntimationDiff => ({
    comparable: false,
    reason,
    lines: [],
    cleanMatch: false,
    mismatchCount: 0,
    notComparableCount: 0,
  });
  if (proposal.noticeKind.value !== 'INTIMATION_143_1') {
    return empty('Only a section 143(1) intimation carries computed figures to compare.');
  }
  if (output === null)
    return empty('The case has no frozen return package with a computation to compare with.');

  const frozen = frozenFiguresOf(output);
  const lines: IntimationDiffLine[] = [];

  for (const row of proposal.lines) {
    const ours = frozen[row.code] ?? null;
    const base = {
      code: row.code,
      label: row.label,
      intimationFiled: row.filed,
      intimationComputed: row.computed,
      frozen: ours,
      snippet: row.snippet,
    };
    const computed = row.computed === null ? null : toPaise(row.computed);
    const filed = row.filed === null ? null : toPaise(row.filed);
    const mine = ours === null ? null : toPaise(ours);
    if (mine === null || computed === null) {
      lines.push({
        ...base,
        status: 'NOT_COMPARABLE',
        delta: null,
        returnFigureDiffers: false,
        note:
          mine === null
            ? 'The frozen computation does not publish this figure.'
            : 'The intimation figure was not read.',
      });
      continue;
    }
    const returnFigureDiffers = filed !== null && filed !== mine;
    lines.push({
      ...base,
      status: computed === mine ? 'MATCH' : 'MISMATCH',
      delta: computed === mine ? null : fromPaise(computed - mine),
      returnFigureDiffers,
      note: returnFigureDiffers
        ? 'The intimation\'s "as per return" figure differs from the frozen package; a different return version may have been filed.'
        : null,
    });
  }

  // Demand or refund, signed like the engine: positive payable, negative refund.
  if (proposal.outcome) {
    const outcomeValue = toPaise(proposal.outcome.amount);
    const signed =
      outcomeValue === null
        ? null
        : proposal.outcome.kind === 'REFUND'
          ? -outcomeValue
          : outcomeValue;
    const ours = frozen.NET_PAYABLE_OR_REFUND ?? null;
    const mine = ours === null ? null : toPaise(ours);
    const base = {
      code: 'NET_PAYABLE_OR_REFUND',
      label: proposal.outcome.kind === 'REFUND' ? 'Refund determined' : 'Demand / net payable',
      intimationFiled: null,
      intimationComputed: signed === null ? null : fromPaise(signed),
      frozen: ours,
      snippet: proposal.outcome.snippet,
      returnFigureDiffers: false,
    };
    if (signed === null || mine === null) {
      lines.push({
        ...base,
        status: 'NOT_COMPARABLE',
        delta: null,
        note:
          mine === null
            ? 'The frozen computation does not publish a net payable or refund.'
            : 'The amount was not read.',
      });
    } else {
      lines.push({
        ...base,
        status: signed === mine ? 'MATCH' : 'MISMATCH',
        delta: signed === mine ? null : fromPaise(signed - mine),
        note: null,
      });
    }
  }

  const mismatchCount = lines.filter((line) => line.status === 'MISMATCH').length;
  const notComparableCount = lines.filter((line) => line.status === 'NOT_COMPARABLE').length;
  const matched = lines.filter((line) => line.status === 'MATCH').length;
  return {
    comparable: true,
    reason: null,
    lines,
    mismatchCount,
    notComparableCount,
    cleanMatch:
      matched > 0 &&
      mismatchCount === 0 &&
      !lines.some((line) => line.returnFigureDiffers) &&
      proposal.outcome !== null &&
      lines.some((line) => line.code === 'NET_PAYABLE_OR_REFUND' && line.status === 'MATCH'),
  };
}

export interface RectificationNoteContext {
  caseReference: string | null;
  frozenPackageVersion: number | null;
  frozenPayloadSha256: string | null;
}

/**
 * Draft working note for a section 154 rectification. Returns null when there is nothing
 * to rectify. It lists differences only; whether each is a mistake apparent from the record
 * is the preparer's judgement and the note says so.
 */
export function draftRectificationNote(
  proposal: IntimationProposal,
  diff: IntimationDiff,
  context: RectificationNoteContext,
): string | null {
  const mismatches = diff.lines.filter((line) => line.status === 'MISMATCH');
  if (!diff.comparable || mismatches.length === 0) return null;

  const out: string[] = [];
  out.push('DRAFT SECTION 154 RECTIFICATION WORKING NOTE - FOR PREPARER EDITING');
  out.push(
    'NOT SENT. NOT SUBMITTED. This text is not filed anywhere; any rectification request must be made by an authorised person on the e-filing portal.',
  );
  out.push(
    'ASSUMPTION_OWNER_UNVERIFIED: section 154 applicability, the time limit and the wording below are engineering drafts; verify before use.',
  );
  out.push('');
  out.push(
    `Intimation: section ${proposal.section.value ?? '[not read]'}  AY ${proposal.assessmentYear.value ?? '[not read]'}`,
  );
  out.push(`Date of intimation: ${proposal.noticeDate.value ?? '[not read]'}`);
  out.push(
    `DIN / reference: ${proposal.din.value ?? '[DIN not read]'} / ${proposal.referenceNumber.value ?? '[reference not read]'}`,
  );
  out.push(`PAN: ${proposal.panMasked.value ?? '[not read]'} (masked)`);
  if (context.caseReference) out.push(`Case: ${context.caseReference}`);
  if (context.frozenPackageVersion !== null) {
    out.push(
      `Compared with frozen return package version ${context.frozenPackageVersion}` +
        (context.frozenPayloadSha256
          ? ` (payload sha256 ${context.frozenPayloadSha256.slice(0, 16)}...)`
          : ''),
    );
  }
  out.push('');
  out.push('Differences between the intimation and the return as computed in TaxSuite:');
  mismatches.forEach((line, index) => {
    out.push(
      `${index + 1}. ${line.label}: intimation ${line.intimationComputed ?? '?'}; return as computed ${line.frozen ?? '?'}; difference ${line.delta ?? '?'}`,
    );
    if (line.returnFigureDiffers) {
      out.push(
        `   Note: the intimation's own "as per return" figure (${line.intimationFiled}) differs from the frozen package - confirm which return version was filed.`,
      );
    }
    out.push(`   Source: ${line.snippet}`);
  });
  const returnDiffers = diff.lines.filter(
    (line) => line.returnFigureDiffers && line.status !== 'MISMATCH',
  );
  if (returnDiffers.length > 0) {
    out.push('');
    out.push(
      'Rows where the "as per return" column differs from the frozen package although the department figure agrees:',
    );
    returnDiffers.forEach((line) =>
      out.push(
        `- ${line.label}: intimation shows ${line.intimationFiled}, frozen package ${line.frozen}`,
      ),
    );
  }
  out.push('');
  out.push('For the preparer to decide before any request is made:');
  out.push(
    '- Whether each difference is a mistake apparent from the record, or needs a revised return or another remedy.',
  );
  out.push(
    '- Whether the filed return matches the frozen package (check the portal copy of the return).',
  );
  out.push(
    '- Whether supporting documents (TDS/26AS/AIS, challans, computation) are on file for each item.',
  );
  out.push('');
  out.push(
    'Proposed grounds (edit): [state the grounds, citing the return, challan or statement relied on]',
  );
  out.push('Relief sought (edit): [state the corrected figures]');
  return out.join('\n');
}
