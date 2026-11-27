import { describe, expect, it } from 'vitest';
import { parseMoney } from '../money';
import { portalGrossTotalIncome, portalTaxChain } from './portal-chain';

const m = (v: string) => parseMoney(v);

describe('portal tax chain (A-021)', () => {
  it('derives gross, net, total and the balance from the form lines', () => {
    const chain = portalTaxChain({
      taxAfterRebate: m('62500'),
      cess: m('2500'),
      relief: m('1000'),
      interestLines: [m('0'), m('1200'), m('300'), m('0')],
      totalPaid: m('50000'),
    });
    expect(chain.grossTaxLiability.toString()).toBe('65000');
    expect(chain.netTaxLiability.toString()).toBe('64000');
    expect(chain.totalInterest.toString()).toBe('1500');
    expect(chain.totalTaxAndInterest.toString()).toBe('65500');
    expect(chain.balancePayable?.toString()).toBe('15500');
    expect(chain.refundDue?.toString()).toBe('0');
  });

  it('floors net tax at zero and reports a refund when payments exceed the liability', () => {
    const chain = portalTaxChain({
      taxAfterRebate: m('0'),
      cess: m('0'),
      relief: m('500'),
      interestLines: [],
      totalPaid: m('1200'),
    });
    expect(chain.netTaxLiability.toString()).toBe('0');
    expect(chain.balancePayable?.toString()).toBe('0');
    expect(chain.refundDue?.toString()).toBe('1200');
  });

  it('adds surcharge for ITR-2 and omits balance and refund without payments', () => {
    const chain = portalTaxChain({
      taxAfterRebate: m('100000'),
      surcharge: m('10000'),
      cess: m('4400'),
      interestLines: [],
    });
    expect(chain.grossTaxLiability.toString()).toBe('114400');
    expect(chain.balancePayable).toBeUndefined();
    expect(chain.refundDue).toBeUndefined();
  });

  it('sums rounded income heads exactly', () => {
    expect(portalGrossTotalIncome([m('100000'), m('0.1'), m('0.2')]).toString()).toBe('100000.3');
  });
});
