import { parseMoney, type Decimal } from '../money';

const ZERO = parseMoney('0');
const sum = (values: readonly Decimal[]): Decimal => values.reduce((t, v) => t.plus(v), ZERO);
const floorZero = (value: Decimal): Decimal => (value.isNegative() ? ZERO : value);

export interface PortalTaxChainInput {
  /** Tax after the s.87A rebate, as the return reports it (whole rupees). */
  taxAfterRebate: Decimal;
  surcharge?: Decimal;
  cess: Decimal;
  /** s.89 / s.90 / s.91 relief; nil when none is claimed. */
  relief?: Decimal;
  /** The interest and fee lines: 234A, 234B, 234C, 234F (and 234I for ITR-2). */
  interestLines: readonly Decimal[];
  /** Total of advance tax, TDS, TCS and self-assessment tax already paid. */
  totalPaid?: Decimal;
}

export interface PortalTaxChain {
  grossTaxLiability: Decimal;
  netTaxLiability: Decimal;
  totalInterest: Decimal;
  /** Net tax plus interest and fee: the liability the payments are set against. */
  totalTaxAndInterest: Decimal;
  balancePayable?: Decimal;
  refundDue?: Decimal;
}

/**
 * The department validates the return's tax chain with exact identities (ITR-1 validation rules
 * 26, 27, 105, 106 and 140; ITR-2 rules 525, 530, 536, 537 and 541): gross = tax after rebate +
 * surcharge + cess; net = max(0, gross - relief); the balance and the refund are the two floored
 * differences of liability and payments. The engine rounds the combined figure once under
 * s.288B, while the form reports each line in whole rupees, so the two can differ by a few
 * rupees (assumption A-021). This is the one place that derives the form's chain from the
 * form's own lines; the ITR adapters only map it.
 */
export function portalTaxChain(input: PortalTaxChainInput): PortalTaxChain {
  const grossTaxLiability = sum([input.taxAfterRebate, input.surcharge ?? ZERO, input.cess]);
  const netTaxLiability = floorZero(grossTaxLiability.minus(input.relief ?? ZERO));
  const totalInterest = sum(input.interestLines);
  const totalTaxAndInterest = netTaxLiability.plus(totalInterest);
  const chain: PortalTaxChain = {
    grossTaxLiability,
    netTaxLiability,
    totalInterest,
    totalTaxAndInterest,
  };
  if (input.totalPaid !== undefined) {
    chain.balancePayable = floorZero(totalTaxAndInterest.minus(input.totalPaid));
    chain.refundDue = floorZero(input.totalPaid.minus(totalTaxAndInterest));
  }
  return chain;
}

/** Gross total income as the sum of the already rounded income heads (ITR-4 rule 196). */
export function portalGrossTotalIncome(heads: readonly Decimal[]): Decimal {
  return sum(heads);
}
