import { SECTION_LINKS, type SectionLink } from './preview-links';

/**
 * Section-by-section summary of the inputs a preview uses. It is built from the
 * frozen snapshot payload (what a run actually used) or from the current
 * workspace records (what the next run would use), through one shape, so both
 * read the same way. Money is summed in integer paise; nothing is computed
 * beyond counts and recorded totals.
 */
export interface InputsPayload {
  confirmedFacts?: ReadonlyArray<Record<string, unknown>>;
  incomeItems?: ReadonlyArray<Record<string, unknown>>;
  deductionClaims?: ReadonlyArray<Record<string, unknown>>;
  taxCredits?: ReadonlyArray<Record<string, unknown>>;
  taxElections?: ReadonlyArray<Record<string, unknown>>;
  /** Present only in a frozen snapshot; the workspace has no loss-balance endpoint yet. */
  lossBalances?: ReadonlyArray<Record<string, unknown>>;
}

export interface SummaryLine {
  label: string;
  value: string;
}

export interface SectionSummary {
  id: 'salary' | 'otherSources' | 'deductions' | 'credits' | 'elections' | 'facts' | 'losses';
  title: string;
  /** Null where the workspace has no schedule to edit the section. */
  link: SectionLink | null;
  count: number;
  /** Recorded total in rupees where an amount applies; never a computed figure. */
  recordedTotal: string | null;
  lines: SummaryLine[];
  /** Entries in the section that are not supported by a source document or evidence. */
  unconfirmed: number;
}

function paise(value: unknown): bigint {
  if (typeof value !== 'string' || !/^\d+(\.\d{1,2})?$/.test(value)) return 0n;
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function formatPaise(total: bigint): string {
  return `${total / 100n}.${(total % 100n).toString().padStart(2, '0')}`;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function sum(items: ReadonlyArray<Record<string, unknown>>, field: string): bigint {
  return items.reduce((total, item) => total + paise(item[field]), 0n);
}

function countBy(
  items: ReadonlyArray<Record<string, unknown>>,
  key: (item: Record<string, unknown>) => string,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
}

export function summariseInputs(payload: InputsPayload): SectionSummary[] {
  const income = payload.incomeItems ?? [];
  const salary = income.filter((item) => item['headCode'] === 'SALARY');
  const other = income.filter((item) => item['headCode'] === 'OTHER_SOURCES');
  const deductions = payload.deductionClaims ?? [];
  const credits = payload.taxCredits ?? [];
  const elections = payload.taxElections ?? [];
  const facts = payload.confirmedFacts ?? [];

  const noDocument = (items: ReadonlyArray<Record<string, unknown>>) =>
    items.filter((item) => !text(item['sourceDocumentId'])).length;

  const otherByKind = countBy(other, (item) => text(item['subheadCode']) || 'No category');
  const evidence = countBy(deductions, (item) => text(item['evidenceStatus']) || 'NOT_REVIEWED');
  const creditKinds = countBy(credits, (item) => text(item['creditType']) || 'OTHER');

  return [
    {
      id: 'salary',
      title: 'Salary',
      link: SECTION_LINKS.income,
      count: salary.length,
      recordedTotal: formatPaise(sum(salary, 'grossAmount')),
      lines: [{ label: 'Entries without a source document', value: String(noDocument(salary)) }],
      unconfirmed: noDocument(salary),
    },
    {
      id: 'otherSources',
      title: 'Other sources',
      link: SECTION_LINKS.income,
      count: other.length,
      recordedTotal: formatPaise(sum(other, 'grossAmount')),
      lines: [...otherByKind.entries()].map(([label, value]) => ({ label, value: String(value) })),
      unconfirmed: noDocument(other),
    },
    {
      id: 'deductions',
      title: 'Deduction claims',
      link: SECTION_LINKS.deductions,
      count: deductions.length,
      recordedTotal: formatPaise(sum(deductions, 'claimedAmount')),
      lines: [...evidence.entries()].map(([label, value]) => ({
        label: `Evidence: ${label}`,
        value: String(value),
      })),
      unconfirmed: deductions.filter((item) =>
        ['NOT_REVIEWED', 'UNSUPPORTED', 'PARTIAL'].includes(text(item['evidenceStatus'])),
      ).length,
    },
    {
      id: 'credits',
      title: 'Taxes paid',
      link: SECTION_LINKS.credits,
      count: credits.length,
      recordedTotal: formatPaise(sum(credits, 'amountClaimed')),
      lines: [...creditKinds.entries()].map(([label, value]) => ({ label, value: String(value) })),
      unconfirmed: noDocument(credits),
    },
    {
      id: 'elections',
      title: 'Elections',
      link: SECTION_LINKS.elections,
      count: elections.length,
      recordedTotal: null,
      lines: elections.map((item) => ({
        label: text(item['electionCode']),
        value: String(item['selectedValue'] ?? ''),
      })),
      unconfirmed: 0,
    },
    {
      id: 'facts',
      title: 'Confirmed facts',
      link: SECTION_LINKS.documents,
      count: facts.length,
      recordedTotal: null,
      lines: [],
      unconfirmed: 0,
    },
    {
      id: 'losses',
      title: 'Loss balances',
      link: null,
      count: payload.lossBalances?.length ?? 0,
      recordedTotal:
        payload.lossBalances === undefined
          ? null
          : formatPaise(sum(payload.lossBalances, 'closingAmount')),
      lines:
        payload.lossBalances === undefined
          ? [{ label: 'Read when a snapshot is frozen', value: 'see requirements' }]
          : payload.lossBalances.length > 0
            ? [
                {
                  label: 'Not supported by any approved rule: the run is blocked',
                  value: 'blocked',
                },
              ]
            : [],
      unconfirmed: 0,
    },
  ];
}

export interface ProvenanceRow {
  section: string;
  label: string;
  /** Where the value came from; manual means recorded by a preparer with no document. */
  origin: 'DOCUMENT' | 'MANUAL';
  sourceDocumentId: string | null;
  sourceReference: string | null;
}

/**
 * One row per frozen entry saying which source document, if any, supports it.
 * It reads the snapshot payload only, so a reviewer sees what the run used and
 * never a later edit.
 */
export function provenanceRows(payload: InputsPayload): ProvenanceRow[] {
  const row = (section: string, label: string, item: Record<string, unknown>): ProvenanceRow => {
    const sourceDocumentId = text(item['sourceDocumentId']) || null;
    return {
      section,
      label: label || 'Unlabelled entry',
      origin: sourceDocumentId ? 'DOCUMENT' : 'MANUAL',
      sourceDocumentId,
      sourceReference: text(item['sourceReference']) || null,
    };
  };
  return [
    ...(payload.confirmedFacts ?? []).map((item) =>
      row('Confirmed fact', text(item['factCode']), item),
    ),
    ...(payload.incomeItems ?? []).map((item) =>
      row(
        'Income',
        [text(item['headCode']), text(item['subheadCode']), text(item['sourceName'])]
          .filter(Boolean)
          .join(' · '),
        item,
      ),
    ),
    ...(payload.deductionClaims ?? []).map((item) =>
      row('Deduction', text(item['provisionCode']), item),
    ),
    ...(payload.taxCredits ?? []).map((item) => row('Tax credit', text(item['creditType']), item)),
  ];
}
