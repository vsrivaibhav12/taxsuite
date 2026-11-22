import { describe, expect, it } from 'vitest';
import fixture from './engine-synthetic-001.fixture.json';
import { computeTaxCase } from '../compute';
import { syntheticRequest } from './test-support';

/**
 * Engineering regression only. The fixture's expected values are hand-derived
 * from the synthetic parameters; they are not law, not a CA-approved result,
 * and cannot satisfy R9. See docs/WAVE2_TAX_ENGINE.md section 7.
 */
describe('ENGINE-SYNTHETIC-001 regression fixture', () => {
  it('is explicitly engineering-only and not a golden case', () => {
    expect(fixture.classification).toBe('ENGINEERING_ONLY');
    expect(fixture.promotable).toBe(false);
    expect(fixture.goldenFixtureEligible).toBe(false);
    expect(fixture.releaseEligible).toBe(false);
    expect(fixture.fixtureId.startsWith('GOLD-')).toBe(false);
  });

  it('has no statutory period or framework label', () => {
    expect(fixture.scenario.statutoryPeriod).toBeNull();
    expect(fixture.scenario.periodLabel).toBe('SYNTHETIC_NO_STATUTORY_PERIOD');
    expect(fixture.scenario.frameworkLabel).toBe('SYNTHETIC_NO_STATUTORY_FRAMEWORK');
    expect('taxPeriod' in fixture.scenario).toBe(false);
    expect(fixture.scenario.periodLabel).not.toMatch(/ACT_|AY|TY|FY/);
    expect(fixture.scenario.frameworkLabel).not.toMatch(/ACT_|AY|TY|FY/);
  });

  it('reproduces the stored selected-regime result', () => {
    const output = computeTaxCase(syntheticRequest());
    const expected = fixture.expected;

    expect(output.selectedRegimeCode).toBe(expected.selectedRegimeCode);
    expect(output.incomeByHead).toEqual(expected.incomeByHead);
    expect(output.grossTotalIncome).toBe(expected.grossTotalIncome);
    expect(output.deductionsAllowed).toBe(expected.deductionsAllowed);
    expect(output.totalIncome).toBe(expected.totalIncome);
    expect(output.normalRateTax).toBe(expected.normalRateTax);
    expect(output.specialRateTax).toBe(expected.specialRateTax);
    expect(output.rebate).toBe(expected.rebate);
    expect(output.surcharge).toBe(expected.surcharge);
    expect(output.cess).toBe(expected.cess);
    expect(output.interest.status).toBe(expected.interest.status);
    expect(output.interest.total).toBe(expected.interest.total);
    expect(output.interest.components.map((component) => component.code)).toEqual(
      expected.interest.componentCodes,
    );
    expect(output.grossTaxLiability).toBe(expected.grossTaxLiability);
    expect(output.taxCreditsAllowed).toBe(expected.taxCreditsAllowed);
    expect(output.netPayableOrRefund).toBe(expected.netPayableOrRefund);
  });

  it('reproduces both regimes through the calculation trace', () => {
    const output = computeTaxCase(syntheticRequest());
    const amounts = (lineCode: string) =>
      output.trace.filter((line) => line.lineCode === lineCode).map((line) => line.amount);

    expect(amounts('GTI.OLD')).toEqual([fixture.regimes.OLD.grossTotalIncome]);
    expect(amounts('DEDUCTIONS.TOTAL')).toEqual([
      fixture.regimes.OLD.deductionsAllowed,
      fixture.regimes.NEW.deductionsAllowed,
    ]);
    expect(amounts('TOTAL_INCOME.OLD')).toEqual([fixture.regimes.OLD.totalIncome]);
    expect(amounts('TAX.SLAB_TOTAL.OLD')).toEqual([fixture.regimes.OLD.slabTax]);
    expect(amounts('REBATE.OLD')).toEqual([fixture.regimes.OLD.rebate]);
    expect(amounts('SURCHARGE.OLD')).toEqual([fixture.regimes.OLD.surcharge]);
    expect(amounts('GTI.NEW')).toEqual([fixture.regimes.NEW.grossTotalIncome]);
    expect(amounts('TOTAL_INCOME.NEW')).toEqual([fixture.regimes.NEW.totalIncome]);
    expect(amounts('TAX.SLAB_TOTAL.NEW')).toEqual([fixture.regimes.NEW.slabTax]);
    expect(amounts('REBATE.NEW')).toEqual([fixture.regimes.NEW.rebate]);
    expect(amounts('SURCHARGE.NEW')).toEqual([fixture.regimes.NEW.surcharge]);
    expect(amounts('CESS')).toEqual([fixture.regimes.OLD.cess, fixture.regimes.NEW.cess]);
    expect(amounts('REGIME.COMPARISON')).toEqual([fixture.regimes.NEW.liability]);
    expect(amounts('TAX.GROSS_LIABILITY')).toEqual([fixture.regimes.NEW.liability]);
    expect(amounts('PAYABLE.OR_REFUND')).toEqual([
      fixture.expected.netPayableOrRefund.replace('-', ''),
    ]);
  });

  it('is byte-identical for the same snapshot, release and computedAt', () => {
    const first = computeTaxCase(syntheticRequest());
    const second = computeTaxCase(syntheticRequest());
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});
