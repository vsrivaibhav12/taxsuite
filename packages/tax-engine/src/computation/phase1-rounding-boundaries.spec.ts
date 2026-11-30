import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '../ay2026-27-release';
import { formatDecimal, parseMoney } from '../money';
import { IssueCollector } from './blockers';
import { RuleParameterReader } from './parameters';
import { applyRounding, readRoundingPolicies } from './rounding';

/**
 * Item 2: every released rounding policy, tested immediately below, exactly at and immediately
 * above each rounding boundary. Expected values are worked with integer arithmetic here, not
 * taken from the engine. Owner-unverified (assumption A-257 series of rounding policies).
 */
function policies() {
  const issues = new IssueCollector();
  const reader = new RuleParameterReader(createAy202627Bundle(), '2026-03-31', issues);
  const found = readRoundingPolicies({
    reader,
    framework: 'ACT_1961',
    periodCode: 'FY2025-26',
    asOf: '2026-03-31',
    preview: false,
    issues,
  });
  expect(issues.list()).toEqual([]);
  return found;
}

/** Expected result, paise discarded first, to a unit of whole rupees. */
function expected(paise: bigint, unit: bigint, method: string): bigint {
  const rupees = paise / 100n; // paise discarded (truncated toward zero)
  const remainder = rupees % unit;
  const base = rupees - remainder;
  if (method === 'DOWN') return base; // rule 119A(c): a fraction of Rs 100 is ignored
  return remainder * 2n >= unit ? base + unit : base;
}

describe('released rounding policies at their boundaries', () => {
  const all = policies();

  it('releases a policy for every stage the engine rounds', () => {
    expect(all.map((policy) => policy.targetStage).sort()).toEqual(
      expect.arrayContaining(['INTEREST_BASE', 'REFUND_OR_PAYABLE', 'TAX_PAYABLE', 'TOTAL_INCOME']),
    );
  });

  for (const stage of ['TOTAL_INCOME', 'TAX_PAYABLE', 'REFUND_OR_PAYABLE', 'INTEREST_BASE']) {
    it(`${stage}: below, at and above every boundary in a unit`, () => {
      const policy = all.find((entry) => entry.targetStage === stage);
      if (!policy) return; // a stage with no released policy is left unrounded, by design
      // Rule 119A(c) rounds an interest base down; s.288A and 288B round half up.
      expect(policy.method).toBe(stage === 'INTEREST_BASE' ? 'DOWN' : 'HALF_UP');
      expect(policy.paiseTreatment).toBe('DISCARDED');
      const unit = BigInt(policy.unit);
      for (const multiple of [0n, 1n, 7n, 120000n]) {
        const mid = multiple * unit * 100n + (unit * 100n) / 2n; // exactly half a unit, in paise
        for (const offset of [-100n, -1n, 0n, 1n, 99n, 100n, 101n]) {
          const paise = mid + offset;
          const value = `${paise / 100n}.${(paise % 100n).toString().padStart(2, '0')}`;
          const rounded = applyRounding(policy, parseMoney(value));
          expect(formatDecimal(rounded), `${stage} ${value}`).toBe(
            `${expected(paise, unit, policy.method)}.00`,
          );
        }
      }
    });
  }

  it('rounds Rs 14.99 down and Rs 15.00 up to the nearest ten, with paise dropped first', () => {
    const policy = all.find((entry) => entry.targetStage === 'TAX_PAYABLE');
    if (!policy) throw new Error('TAX_PAYABLE policy missing');
    expect(formatDecimal(applyRounding(policy, parseMoney('14.99')))).toBe('10.00');
    expect(formatDecimal(applyRounding(policy, parseMoney('15.00')))).toBe('20.00');
    expect(formatDecimal(applyRounding(policy, parseMoney('15.99')))).toBe('20.00');
    expect(formatDecimal(applyRounding(policy, parseMoney('4.99')))).toBe('0.00');
    expect(formatDecimal(applyRounding(policy, parseMoney('5.00')))).toBe('10.00');
  });
});
