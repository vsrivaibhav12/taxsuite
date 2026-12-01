import type { UUID } from '@taxsuite/domain';
import type { ImportedFact } from './import-reconciliation';

/**
 * Groups AIS interest lines that report the same bank interest more than once, so the interest is
 * counted once. Pure and exact (paise), no tolerance.
 *
 * ASSUMPTION_OWNER_UNVERIFIED: the AIS contract (taxsuite.ais.v1) has no SFT record type and no
 * joint-holder field. A SAVINGS_INTEREST or FD_INTEREST record is treated as the SFT-reported side
 * (bank interest reported under the statement of financial transactions), and a section 194A TDS
 * record as the TDS side. Two SFT records of the same payer, category and amount are only a
 * *possible* joint-holder repeat: nothing in the file proves a joint account, and the client's share
 * of a joint account is never inferred here.
 */
export type ClusterKind = 'TDS_194A_SFT_OVERLAP' | 'JOINT_HOLDER_SFT';
export type ClusterCategory = 'SAVINGS_INTEREST' | 'FD_INTEREST';

export interface AisDuplicateCluster {
  kind: ClusterKind;
  category: ClusterCategory;
  payerName: string;
  /** The interest, counted once. */
  amount: string;
  /** SFT-side facts, ordered by id; the first is kept on merge, the rest are the repeats. */
  sftFactIds: UUID[];
  /** Section 194A TDS facts whose amount paid equals the interest; never rejected by a merge. */
  tdsFactIds: UUID[];
  /** Interest that would be counted without merging. */
  countedWithoutMerge: string;
}

const MONEY = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;

function toPaise(value: unknown): bigint | null {
  if (typeof value !== 'string' || !MONEY.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

function fromPaise(value: bigint): string {
  return `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalise(text: unknown): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Payer identity: the TAN when both lines carry one, otherwise the normalised name. */
function payerKey(value: Record<string, unknown>): string {
  const tan = String(value['partyTan'] ?? '').toUpperCase();
  return tan !== '' ? `TAN:${tan}` : `NAME:${normalise(value['partyName'])}`;
}

const byId = (a: ImportedFact, b: ImportedFact): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function clusterAisDuplicates(imports: readonly ImportedFact[]): AisDuplicateCluster[] {
  const ais = imports.filter((fact) => record(fact.value)['source'] === 'AIS').sort(byId);

  // SFT side, grouped by payer + category + amount.
  const groups = new Map<string, ImportedFact[]>();
  for (const fact of ais) {
    const value = record(fact.value);
    const type = value['recordType'];
    if (type !== 'SAVINGS_INTEREST' && type !== 'FD_INTEREST') continue;
    const amount = toPaise(value['reportedAmount']);
    if (amount === null || amount === 0n) continue;
    if (normalise(value['partyName']) === '' && String(value['partyTan'] ?? '') === '') continue;
    const key = [type, payerKey(value), amount.toString()].join('|');
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }

  // TDS side: AIS section 194A entries. Matched on amount paid (the interest) and payer, never on
  // the tax deducted. A TDS line that fits more than one SFT group is ambiguous and is left alone.
  const tdsLines = ais.filter((fact) => {
    const value = record(fact.value);
    return value['recordType'] === 'TDS' && String(value['section']).toUpperCase() === '194A';
  });
  const tdsByGroup = new Map<string, ImportedFact[]>();
  for (const fact of tdsLines) {
    const value = record(fact.value);
    const paid = toPaise(value['amountPaid']);
    if (paid === null) continue;
    const matching = [...groups.keys()].filter((key) => {
      const group = groups.get(key) as ImportedFact[];
      const [, , amount] = key.split('|');
      return (
        amount === paid.toString() && sameParty(record((group[0] as ImportedFact).value), value)
      );
    });
    if (matching.length !== 1) continue;
    const [only] = matching as [string];
    tdsByGroup.set(only, [...(tdsByGroup.get(only) ?? []), fact]);
  }

  const clusters: AisDuplicateCluster[] = [];
  for (const key of [...groups.keys()].sort()) {
    const sft = groups.get(key) as ImportedFact[];
    const tds = tdsByGroup.get(key) ?? [];
    if (sft.length < 2 && tds.length === 0) continue;
    const first = record((sft[0] as ImportedFact).value);
    const amount = toPaise(first['reportedAmount']) as bigint;
    clusters.push({
      kind: sft.length >= 2 ? 'JOINT_HOLDER_SFT' : 'TDS_194A_SFT_OVERLAP',
      category: first['recordType'] as ClusterCategory,
      payerName: String(first['partyName'] ?? ''),
      amount: fromPaise(amount),
      sftFactIds: sft.map((fact) => fact.id),
      tdsFactIds: tds.map((fact) => fact.id),
      countedWithoutMerge: fromPaise(amount * BigInt(sft.length + tds.length)),
    });
  }
  return clusters;
}

/** Same payer: equal TANs when both carry one, otherwise equal normalised names. */
function sameParty(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const a = String(left['partyTan'] ?? '').toUpperCase();
  const b = String(right['partyTan'] ?? '').toUpperCase();
  if (a !== '' && b !== '') return a === b;
  const name = normalise(left['partyName']);
  return name !== '' && name === normalise(right['partyName']);
}
