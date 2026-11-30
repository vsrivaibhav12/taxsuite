import type { TaxCaseInput } from '@taxsuite/domain';
import { parsePaise } from './broker-import';
import { estimateFromInput, signedDifference } from './live-compute';

/**
 * A planning sandbox: change a copy of the case in memory and see what it does to the tax in both
 * regimes. Nothing is saved, no record is created and the case is never touched; the copy is thrown
 * away with the page. Amounts are exact paise.
 */
export interface WhatIfLevers {
  /** Signed rupee amount added to salary (negative reduces it, never below zero). */
  extraSalary: string;
  /** Rupee amount of additional interest income. */
  extraInterest: string;
  /** Extra Chapter VI-A claims to try, by catalogue code. */
  deductions: ReadonlyArray<{ code: string; amount: string }>;
}

export const EMPTY_LEVERS: WhatIfLevers = { extraSalary: '', extraInterest: '', deductions: [] };

export const WHAT_IF_DEDUCTIONS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'SEC_80C', label: '80C (PPF, ELSS, life insurance)' },
  { code: 'SEC_80CCD_1B', label: '80CCD(1B) additional NPS' },
  { code: 'SEC_80D', label: '80D health insurance' },
  { code: 'SEC_80E', label: '80E education-loan interest' },
  { code: 'SEC_80TTA', label: '80TTA savings interest' },
];

const text = (paise: bigint): string => {
  const abs = paise < 0n ? -paise : paise;
  return `${paise < 0n ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
};

let counter = 0;
const nextId = (): string =>
  `00000000-0000-4000-8000-${(counter += 1).toString(16).padStart(12, '0')}`;

export function hasLevers(levers: WhatIfLevers): boolean {
  return (
    (parsePaise(levers.extraSalary) ?? 0n) !== 0n ||
    (parsePaise(levers.extraInterest) ?? 0n) > 0n ||
    levers.deductions.some((entry) => (parsePaise(entry.amount) ?? 0n) > 0n)
  );
}

/** A modified copy of the input; the original is not changed. */
export function applyLevers(input: TaxCaseInput, levers: WhatIfLevers): TaxCaseInput {
  const copy = structuredClone(input);
  const salary = parsePaise(levers.extraSalary) ?? 0n;
  if (salary !== 0n) {
    const existing = copy.incomeItems.find((item) => item.headCode === 'SALARY');
    if (existing) {
      const next = (parsePaise(existing.grossAmount) ?? 0n) + salary;
      existing.grossAmount = text(next < 0n ? 0n : next);
    } else if (salary > 0n) {
      copy.incomeItems.push({
        id: nextId(),
        headCode: 'SALARY',
        sourceName: 'What-if salary',
        grossAmount: text(salary),
        exemptAmount: '0.00',
        currencyCode: 'INR',
        details: { employerName: 'What-if salary', professionalTax: '0.00' },
      });
    }
  }
  const interest = parsePaise(levers.extraInterest) ?? 0n;
  if (interest > 0n) {
    copy.incomeItems.push({
      id: nextId(),
      headCode: 'OTHER_SOURCES',
      subheadCode: 'BANK_INTEREST',
      sourceName: 'What-if interest',
      grossAmount: text(interest),
      exemptAmount: '0.00',
      currencyCode: 'INR',
      details: { sourceCategory: 'SAVINGS_ACCOUNT_INTEREST' },
    });
  }
  for (const entry of levers.deductions) {
    const amount = parsePaise(entry.amount) ?? 0n;
    if (amount <= 0n) continue;
    const existing = copy.deductions.find((claim) => claim.provisionCode === entry.code);
    if (existing) {
      existing.claimedAmount = text((parsePaise(existing.claimedAmount) ?? 0n) + amount);
    } else {
      copy.deductions.push({
        id: nextId(),
        provisionCode: entry.code,
        claimedAmount: text(amount),
        evidenceStatus: 'NOT_REVIEWED',
        details: {},
      });
    }
  }
  return copy;
}

export interface WhatIfRow {
  regimeCode: string;
  totalIncomeBefore: string;
  totalIncomeAfter: string;
  taxBefore: string;
  taxAfter: string;
  /** Tax with the changes minus tax without, as a signed decimal. */
  change: string;
}

export type WhatIfResult = { ok: true; rows: WhatIfRow[] } | { ok: false; reason: string };

export function compareWhatIf(input: TaxCaseInput, levers: WhatIfLevers): WhatIfResult {
  const before = estimateFromInput(input);
  const after = estimateFromInput(applyLevers(input, levers));
  if (!before.ok) return { ok: false, reason: before.reason };
  if (!after.ok) return { ok: false, reason: after.reason };
  const rows = (before.output.regimeComparison ?? []).map((entry): WhatIfRow => {
    const changed = after.output.regimeComparison?.find(
      (candidate) => candidate.regimeCode === entry.regimeCode,
    );
    return {
      regimeCode: entry.regimeCode,
      totalIncomeBefore: entry.totalIncome,
      totalIncomeAfter: changed?.totalIncome ?? entry.totalIncome,
      taxBefore: entry.taxBeforeInterest,
      taxAfter: changed?.taxBeforeInterest ?? entry.taxBeforeInterest,
      change: signedDifference(
        changed?.taxBeforeInterest ?? entry.taxBeforeInterest,
        entry.taxBeforeInterest,
      ),
    };
  });
  return { ok: true, rows };
}
