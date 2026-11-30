import type { components } from '@taxsuite/api-client';

type Run = components['schemas']['CalculationRun'];

/**
 * View model for the sticky tax delta bar (item 13): the financial consequence of the current
 * edit, kept visible beside the sheet. It only reads the stored run. It is never a result:
 * a stale or preview run says so, the other regime is shown as a difference (never as a
 * saving, because the bar cannot know that regime is legally open to the taxpayer), and no
 * payable is shown while interest or another component is unresolved.
 */
export interface DeltaBar {
  /** Nothing to show yet. */
  empty: boolean;
  runSequence: number | null;
  /** FINAL and statutory, or one of the reasons the figures are provisional. */
  status: 'FINAL' | 'PREVIEW' | 'NOT_A_TAX_RESULT' | 'STALE';
  grossTotalIncome: string | null;
  totalIncome: string | null;
  appliedRegime: string | null;
  /** Other regimes' tax before interest minus the applied regime's, as signed decimal strings. */
  differences: Array<{ regimeCode: string; difference: string }>;
  /** Net payable or refund; null whenever it is not final. */
  netPayableOrRefund: string | null;
  /** Why the payable is not shown, when it is not. */
  payableNote: string | null;
  blockers: number;
  warnings: number;
}

function paise(value: string): bigint {
  const negative = value.startsWith('-');
  const [whole = '0', fraction = '00'] = value.replace('-', '').split('.');
  const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  return negative ? -result : result;
}

function text(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}

export function buildDeltaBar(
  run: Run | null,
  context: { stale: boolean; blockers: number; warnings: number },
): DeltaBar {
  const output = run?.output ?? null;
  if (!run || !output) {
    return {
      empty: true,
      runSequence: null,
      status: 'STALE',
      grossTotalIncome: null,
      totalIncome: null,
      appliedRegime: null,
      differences: [],
      netPayableOrRefund: null,
      payableNote: 'No computation yet.',
      blockers: context.blockers,
      warnings: context.warnings,
    };
  }
  const status: DeltaBar['status'] = context.stale
    ? 'STALE'
    : run.resultStatus === 'NOT_A_TAX_RESULT'
      ? 'NOT_A_TAX_RESULT'
      : output.computationMode === 'PREVIEW'
        ? 'PREVIEW'
        : 'FINAL';

  const comparison = output.regimeComparison ?? [];
  const applied = comparison.find((entry) => entry.applied);
  const differences = applied
    ? comparison
        .filter((entry) => !entry.applied)
        .map((entry) => ({
          regimeCode: entry.regimeCode,
          difference: text(paise(entry.taxBeforeInterest) - paise(applied.taxBeforeInterest)),
        }))
    : [];

  let netPayableOrRefund: string | null = null;
  let payableNote: string | null = null;
  if (output.netPayableOrRefund === undefined) {
    payableNote = `Interest is ${output.interest.status}; the payable is not final and is not shown as zero.`;
  } else if (status !== 'FINAL') {
    payableNote =
      status === 'STALE'
        ? 'Inputs changed since this run; recompute for the payable.'
        : 'Not a tax result; no payable is shown.';
  } else {
    netPayableOrRefund = output.netPayableOrRefund;
  }

  return {
    empty: false,
    runSequence: run.runSequence,
    status,
    grossTotalIncome: output.grossTotalIncome,
    totalIncome: output.totalIncome,
    appliedRegime: output.selectedRegimeCode,
    differences,
    netPayableOrRefund,
    payableNote,
    blockers: context.blockers,
    warnings: context.warnings,
  };
}
