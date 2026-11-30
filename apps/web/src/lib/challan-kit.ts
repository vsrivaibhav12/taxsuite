import type { components } from '@taxsuite/api-client';

type Run = components['schemas']['CalculationRun'];

/**
 * Payment kit for Challan ITNS 280 (item 18): the field-by-field breakup of the tax payable,
 * ready to copy into the portal by hand. It only reads a stored run; it pays nothing, files
 * nothing and records nothing (R11, R14). Interest is never reset: when the output carries no
 * payable (interest unresolved) the kit refuses rather than showing a figure.
 *
 * Appropriation follows s.140A(1): a payment is applied first to the s.234F fee, then to interest,
 * then to tax. The fee comes from the engine's interest components. Within tax the portal wants income tax, surcharge and cess separately; they are shared
 * out in proportion to the liability, with the rounding remainder placed on income tax.
 * Assumption A-259, owner-unverified.
 */
export interface ChallanField {
  key: string;
  label: string;
  value: string;
}

export type ChallanKit =
  | { ok: true; amount: string; fields: ChallanField[]; notes: string[] }
  | { ok: false; reason: string };

const PAISE = /^-?\d+\.\d{2}$/;

function toPaise(value: string): bigint {
  if (!PAISE.test(value)) throw new Error(`Not a two-decimal amount: ${value}`);
  const negative = value.startsWith('-');
  const [whole = '0', fraction = '00'] = value.replace('-', '').split('.');
  const paise = BigInt(whole) * 100n + BigInt(fraction);
  return negative ? -paise : paise;
}

function fromPaise(paise: bigint): string {
  const negative = paise < 0n;
  const absolute = negative ? -paise : paise;
  return `${negative ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}

/** Assessment year (2026-27) from a period code: FY2025-26 or AY2026-27; anything else is unknown. */
export function assessmentYearOf(periodCode: string): string | null {
  const fy = /^FY(\d{4})-(\d{2})$/.exec(periodCode);
  if (fy) {
    const start = Number(fy[1]) + 1;
    return `${start}-${String((Number(fy[2]) + 1) % 100).padStart(2, '0')}`;
  }
  const ay = /^AY(\d{4}-\d{2})$/.exec(periodCode);
  return ay ? (ay[1] as string) : null;
}

export function buildChallanKit(
  run: Pick<Run, 'output' | 'resultStatus' | 'computationMode'> | null,
  options: { periodCode: string; paymentType: 'SELF_ASSESSMENT' | 'ADVANCE_TAX'; stale: boolean },
): ChallanKit {
  const output = run?.output ?? null;
  if (!output) return { ok: false, reason: 'No computed run to take the payment from.' };
  if (options.stale) {
    return { ok: false, reason: 'The inputs changed after this run; recompute before paying.' };
  }
  if (run?.computationMode === 'PREVIEW' || run?.resultStatus === 'NOT_A_TAX_RESULT') {
    return { ok: false, reason: 'This run is NOT A TAX RESULT; no payment is shown.' };
  }
  const assessmentYear = assessmentYearOf(options.periodCode);
  if (!assessmentYear) {
    return {
      ok: false,
      reason: `Period ${options.periodCode} has no assessment year; challan fields are not shown.`,
    };
  }
  if (output.netPayableOrRefund === undefined || output.grossTaxLiability === undefined) {
    return {
      ok: false,
      reason: `Interest is ${output.interest.status}, so the payable is not final. It is not shown as zero.`,
    };
  }
  let payable: bigint;
  let liability: bigint;
  let surcharge: bigint;
  let cess: bigint;
  let interest: bigint;
  let fee: bigint;
  try {
    payable = toPaise(output.netPayableOrRefund);
    liability = toPaise(output.grossTaxLiability);
    surcharge = toPaise(output.surcharge);
    cess = toPaise(output.cess);
    // interest.total includes the s.234F fee, which is appropriated first and shown apart.
    const feeComponent = output.interest.components.find((component) =>
      component.code.includes('234F'),
    );
    fee = feeComponent?.amount ? toPaise(feeComponent.amount) : 0n;
    interest = toPaise(output.interest.total ?? '0.00') - fee;
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  }
  if (payable <= 0n) {
    return { ok: false, reason: 'Nothing is payable; the run shows a refund or a nil balance.' };
  }

  const tax = liability - interest - fee; // income tax + surcharge + cess
  // s.140A(1): a payment goes first to the s.234F fee, then to interest, then to tax.
  const feePaid = payable < fee ? payable : fee;
  const afterFee = payable - feePaid;
  const interestPaid = afterFee < interest ? afterFee : interest;
  const taxPaid = afterFee - interestPaid;
  let surchargePaid = 0n;
  let cessPaid = 0n;
  if (tax > 0n) {
    surchargePaid = (taxPaid * surcharge) / tax;
    cessPaid = (taxPaid * cess) / tax;
  }
  const incomeTaxPaid = taxPaid - surchargePaid - cessPaid;

  const fields: ChallanField[] = [
    { key: 'majorHead', label: 'Major head', value: '0021 (Income tax other than companies)' },
    {
      key: 'minorHead',
      label: 'Type of payment',
      value:
        options.paymentType === 'ADVANCE_TAX' ? '100 (Advance tax)' : '300 (Self assessment tax)',
    },
    { key: 'assessmentYear', label: 'Assessment year', value: assessmentYear },
    { key: 'incomeTax', label: 'Income tax', value: fromPaise(incomeTaxPaid) },
    { key: 'surcharge', label: 'Surcharge', value: fromPaise(surchargePaid) },
    { key: 'cess', label: 'Health and education cess', value: fromPaise(cessPaid) },
    { key: 'interest', label: 'Interest', value: fromPaise(interestPaid) },
    { key: 'penalty', label: 'Penalty', value: '0.00' },
    {
      key: 'fee234F',
      label: 'Fee under section 234F (part of the total)',
      value: fromPaise(feePaid),
    },
    { key: 'others', label: 'Others', value: '0.00' },
    { key: 'total', label: 'Total', value: fromPaise(payable) },
  ];
  const notes = [
    'Owner-unverified: the computation behind these figures is not yet marked VERIFIED in the Verification Register.',
    'On the e-Pay Tax screen choose the Income Tax Act 1961 option, then Income Tax (Other than Companies) with Self-Assessment Tax (300) for assessment year 2026-27.',
    'The portal help names no separate box for the s.234F fee (the minor head 500 list covers other fees, such as s.234G, but not 234F); it is paid inside the self-assessment total, so check the total on the portal against the total here.',
    'The fee under s.234F is applied first, then interest, then tax (s.140A(1)); the split of tax between income tax, surcharge and cess is proportional.',
    'After paying, add the BSR code, date and serial number from the challan as a tax credit with its document; interest is then recomputed from the payment date, never set to zero.',
  ];
  return { ok: true, amount: fromPaise(payable), fields, notes };
}
