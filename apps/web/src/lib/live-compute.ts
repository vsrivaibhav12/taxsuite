import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { computeTaxCase, createAy202627Bundle } from '@taxsuite/tax-engine';
import type { CanvasData } from './canvas-data';

/**
 * Live estimate: the same pure tax engine the server runs, executed in the browser on the loaded
 * canvas data, so the figures follow every saved edit without a snapshot or a round trip. It is an
 * estimate, never a filed figure: the authoritative result is still a server run on a frozen
 * snapshot, and a live figure that disagrees with it is a reason to recompute, not to trust either.
 *
 * It mirrors how the server maps stored records to engine input (`buildTaxCaseInput`): only
 * confirmed facts, no deduction detail, and `PREVIEW` mode. Cases the browser cannot model faithfully
 * (a different law framework or period, or books-based business income that needs the confirmed trial
 * balance) report why instead of showing a number.
 */
export type LiveEstimate =
  { ok: true; output: TaxComputationOutput } | { ok: false; reason: string };

/** Same constant the server stamps on a run; the bundle's compatibility range is checked against it. */
const ENGINE_VERSION = '0.1.0';
const FY = /^FY(\d{4})-\d{2}$/;
/** The engine validates the reference's format; a live estimate has no frozen snapshot, so it is a placeholder. */
const LIVE_SNAPSHOT = {
  id: '00000000-0000-4000-8000-000000000000',
  sha256: '0'.repeat(64),
  confirmed: false,
};

type Row = Record<string, unknown>;

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function obj(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function buildLiveInput(data: CanvasData): TaxCaseInput | string {
  const taxCase = data.taxCase;
  if (taxCase.framework !== 'ACT_1961')
    return 'Live estimate covers the Income-tax Act, 1961 only.';
  const match = FY.exec(taxCase.periodCode);
  if (!match) return `Live estimate cannot read the period ${taxCase.periodCode}.`;
  if (taxCase.periodCode !== 'FY2025-26') {
    return 'Live estimate covers FY 2025-26 (AY 2026-27) only.';
  }
  const startYear = Number(match[1]);
  if (
    data.income.some(
      (item) => item.headCode === 'BUSINESS_PROFESSION' && item.details?.['scheme'] === 'BOOKS',
    )
  ) {
    return 'Business on regular books needs the confirmed trial balance; use a server run.';
  }

  const incomeItems = data.income.map((item) => {
    const row = item as unknown as Row;
    return {
      id: item.id,
      headCode: item.headCode,
      ...(str(row['subheadCode']) ? { subheadCode: str(row['subheadCode']) } : {}),
      ...(str(row['sourceName']) ? { sourceName: str(row['sourceName']) } : {}),
      grossAmount: item.grossAmount,
      exemptAmount: item.exemptAmount,
      ...(str(row['taxableAmount']) ? { taxableAmount: str(row['taxableAmount']) } : {}),
      currencyCode: 'INR' as const,
      details: obj(row['details']),
    };
  });

  const input = {
    case: {
      id: taxCase.id,
      firmId: (taxCase as unknown as Row)['firmId'] ?? '',
      clientId: taxCase.clientId,
      taxPeriod: {
        id: taxCase.id,
        framework: 'ACT_1961',
        periodKind: 'FINANCIAL_YEAR',
        periodCode: taxCase.periodCode,
        periodStart: `${startYear}-04-01`,
        periodEnd: `${startYear + 1}-03-31`,
      },
      purpose: taxCase.purpose,
      status: taxCase.status,
      version: taxCase.version,
      ...(taxCase.selectedRegimeCode ? { selectedRegimeCode: taxCase.selectedRegimeCode } : {}),
    },
    facts: data.facts
      .filter((fact) => fact.status === 'CONFIRMED')
      .map((fact) => ({
        id: fact.id,
        caseId: taxCase.id,
        factCode: fact.factCode,
        value: fact.value,
        status: 'CONFIRMED' as const,
        provenance: {},
        version: 1,
      })),
    incomeItems,
    capitalTransactions: data.capitalTransactions.map((item) => {
      const row = item as unknown as Row;
      return {
        id: item.id,
        assetClass: str(row['assetClass']) ?? '',
        ...(str(row['assetIdentifier']) ? { assetIdentifier: str(row['assetIdentifier']) } : {}),
        transactionType: row['transactionType'],
        ...(str(row['acquisitionDate']) ? { acquisitionDate: str(row['acquisitionDate']) } : {}),
        ...(str(row['transferDate']) ? { transferDate: str(row['transferDate']) } : {}),
        ...(str(row['quantity']) ? { quantity: str(row['quantity']) } : {}),
        ...(str(row['grossConsideration'])
          ? { grossConsideration: str(row['grossConsideration']) }
          : {}),
        transferExpenses: str(row['transferExpenses']) ?? '0.00',
        ...(str(row['acquisitionCost']) ? { acquisitionCost: str(row['acquisitionCost']) } : {}),
        improvementCost: str(row['improvementCost']) ?? '0.00',
        sttAmount: str(row['sttAmount']) ?? '0.00',
        details: obj(row['details']),
      };
    }),
    deductions: data.deductions.map((item) => {
      const row = item as unknown as Row;
      return {
        id: item.id,
        provisionCode: item.provisionCode,
        claimedAmount: item.claimedAmount,
        ...(str(row['eligibleAmount']) ? { eligibleAmount: str(row['eligibleAmount']) } : {}),
        ...(str(row['approvedAmount']) ? { approvedAmount: str(row['approvedAmount']) } : {}),
        evidenceStatus: item.evidenceStatus,
        details: obj(row['details']),
      };
    }),
    credits: data.credits.map((item) => {
      const row = item as unknown as Row;
      return {
        id: item.id,
        creditType: item.creditType,
        amountClaimed: item.amountClaimed,
        ...(str(row['deductorOrBank']) ? { deductorOrBank: str(row['deductorOrBank']) } : {}),
        ...(str(row['amountMatched']) ? { amountMatched: str(row['amountMatched']) } : {}),
        ...(str(row['paymentDate']) ? { paymentDate: str(row['paymentDate']) } : {}),
        ...(str(row['challanOrReference']) ? { reference: str(row['challanOrReference']) } : {}),
        details: obj(row['details']),
      };
    }),
    losses: data.losses.map((item) => {
      const row = item as unknown as Row;
      return {
        id: item.id,
        lossHeadCode: str(row['lossHeadCode']) ?? '',
        lossTypeCode: str(row['lossTypeCode']) ?? '',
        originPeriodCode: str(row['originPeriodCode']) ?? '',
        openingAmount: str(row['openingAmount']) ?? '0.00',
        utilisedAmount: str(row['utilisedAmount']) ?? '0.00',
        closingAmount: str(row['closingAmount']) ?? '0.00',
        verified: row['verifiedStatus'] === 'VERIFIED',
        ...(str(row['priorReturnFilingDate'])
          ? { priorReturnFilingDate: str(row['priorReturnFilingDate']) }
          : {}),
      };
    }),
    elections: data.elections.map((item) => {
      const row = item as unknown as Row;
      return {
        id: item.id,
        electionCode: item.electionCode,
        selectedValue: row['selectedValue'] ?? null,
        ...(str(row['effectiveFrom']) ? { effectiveFrom: str(row['effectiveFrom']) } : {}),
        ...(str(row['effectiveTo']) ? { effectiveTo: str(row['effectiveTo']) } : {}),
      };
    }),
    accountingSnapshotRefs: [],
  };
  return input as unknown as TaxCaseInput;
}

/** Runs the engine on an already-built input; the what-if sandbox uses it on a modified copy. */
export function estimateFromInput(input: TaxCaseInput): LiveEstimate {
  try {
    const output = computeTaxCase({
      input,
      rules: createAy202627Bundle(),
      engineVersion: ENGINE_VERSION,
      // The engine reads no clock; the case period fixes the date its parameters are tested at.
      computedAt: `${input.case.taxPeriod.periodEnd}T00:00:00.000Z`,
      mode: 'PREVIEW',
      snapshot: LIVE_SNAPSHOT,
    });
    return { ok: true, output };
  } catch (failure) {
    return {
      ok: false,
      reason: failure instanceof Error ? failure.message : 'The live estimate failed.',
    };
  }
}

export function liveEstimate(data: CanvasData): LiveEstimate {
  const input = buildLiveInput(data);
  if (typeof input === 'string') return { ok: false, reason: input };
  return estimateFromInput(input);
}

/** Signed difference of two decimal strings, in paise, exact. */
export function signedDifference(next: string, previous: string): string {
  const toPaise = (value: string): bigint => {
    const negative = value.startsWith('-');
    const [whole = '0', fraction = ''] = value.replace('-', '').split('.');
    const paise = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
    return negative ? -paise : paise;
  };
  const delta = toPaise(next) - toPaise(previous);
  const negative = delta < 0n;
  const absolute = negative ? -delta : delta;
  return `${negative ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}
