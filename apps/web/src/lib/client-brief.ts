import type { TaxComputationOutput } from '@taxsuite/domain';
import { formatInr } from './format-inr';
import { signedDifference } from './live-compute';

/**
 * A one-page, plain-English summary for the client to read and approve: what was earned, the tax
 * under the chosen regime, what is payable or refundable, and the dates that follow. It restates the
 * computed figures and invents none. A figure that is not final says so in the brief itself, and the
 * difference from the other regime is stated as a difference, never as advice.
 */
export interface ClientBrief {
  title: string;
  lines: Array<{ label: string; value: string }>;
  notes: string[];
  nextSteps: string[];
  /** Whether the figures come from a final statutory run. */
  final: boolean;
}

const HEAD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  SALARY: 'Salary',
  HOUSE_PROPERTY: 'House property',
  BUSINESS_PROFESSION: 'Business or profession',
  CAPITAL_GAINS: 'Capital gains',
  OTHER_SOURCES: 'Other sources (interest, dividends)',
});

const isZero = (value: string): boolean => /^-?0+(\.0+)?$/.test(value);

/** The four advance-tax dates of the year after the return's year, with the share due by each. */
export function nextAdvanceTaxDates(periodCode: string): Array<{ date: string; share: string }> {
  const start = Number(/^FY(\d{4})/.exec(periodCode)?.[1] ?? 0) + 1;
  if (!start) return [];
  return [
    { date: `15 June ${start}`, share: '15%' },
    { date: `15 September ${start}`, share: '45% in all' },
    { date: `15 December ${start}`, share: '75% in all' },
    { date: `15 March ${start + 1}`, share: '100%' },
  ];
}

export function buildClientBrief(args: {
  clientName: string;
  periodCode: string;
  assessmentYear: string;
  output: TaxComputationOutput;
  final: boolean;
}): ClientBrief {
  const { output } = args;
  const applied = output.regimeComparison?.find((entry) => entry.applied);
  const other = output.regimeComparison?.find((entry) => !entry.applied);
  const lines: ClientBrief['lines'] = [];

  for (const [head, amount] of Object.entries(output.incomeByHead)) {
    if (isZero(amount)) continue;
    lines.push({ label: HEAD_LABELS[head] ?? head, value: formatInr(amount, true) });
  }
  lines.push({ label: 'Total income', value: formatInr(output.totalIncome, true) });
  if (applied) {
    lines.push({
      label: `Tax under the ${applied.regimeCode.toLowerCase()} regime (before interest)`,
      value: formatInr(applied.taxBeforeInterest, true),
    });
  }
  if (output.interest.status === 'COMPUTED' && output.interest.total !== undefined) {
    lines.push({ label: 'Interest and fee', value: formatInr(output.interest.total, true) });
  }
  if (output.taxCreditsAllowed !== undefined) {
    lines.push({
      label: 'Tax already paid (TDS, advance and other)',
      value: formatInr(output.taxCreditsAllowed, true),
    });
  }
  const payable = output.netPayableOrRefund;
  if (payable !== undefined) {
    const refund = payable.startsWith('-');
    lines.push({
      label: refund ? 'Refund due to you' : 'Balance to pay',
      value: formatInr(refund ? payable.slice(1) : payable, true),
    });
  }

  const notes: string[] = [];
  if (applied && other) {
    const difference = signedDifference(other.taxBeforeInterest, applied.taxBeforeInterest);
    notes.push(
      isZero(difference)
        ? `The ${other.regimeCode.toLowerCase()} regime would give the same tax.`
        : `The ${other.regimeCode.toLowerCase()} regime would give ${formatInr(difference.replace('-', ''), true)} ${difference.startsWith('-') ? 'less' : 'more'} tax. This is a comparison, not advice; the regime follows your election.`,
    );
  }
  if (payable === undefined) {
    notes.push(
      'The final balance is not shown yet because interest or an input is still being confirmed.',
    );
  }
  if (!args.final) {
    notes.push('These figures are a draft summary and are not a filed or final tax result.');
  }

  const nextSteps = [
    'Please confirm that the income, deductions and tax paid above match your records.',
    ...(payable !== undefined && !payable.startsWith('-') && !isZero(payable)
      ? [
          'The balance is paid by challan before the return is filed; we will share the payment details.',
        ]
      : []),
    `Advance tax for the next year, if your tax after TDS is ₹10,000 or more: ${nextAdvanceTaxDates(
      args.periodCode,
    )
      .map((entry) => `${entry.date} (${entry.share})`)
      .join(', ')}.`,
  ];

  return {
    title: `Return summary for ${args.clientName}, ${args.assessmentYear}`,
    lines,
    notes,
    nextSteps,
    final: args.final,
  };
}

/** The same brief as plain text, for a WhatsApp or e-mail message. */
export function briefAsText(brief: ClientBrief): string {
  return [
    brief.title,
    '',
    ...brief.lines.map((line) => `${line.label}: ${line.value}`),
    '',
    ...brief.notes,
    '',
    'Next steps:',
    ...brief.nextSteps.map((step, index) => `${index + 1}. ${step}`),
  ].join('\n');
}
