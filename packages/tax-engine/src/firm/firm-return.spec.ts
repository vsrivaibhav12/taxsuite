import { describe, expect, it } from 'vitest';
import { parseMoney } from '../money';
import { clubbingCandidates } from './clubbing';
import { computeFirm, remunerationLimit, type FirmPartnerInput } from './firm-return';

const partner = (over: Partial<FirmPartnerInput> & { partnerKey: string }): FirmPartnerInput => ({
  name: over.partnerKey,
  profitSharePercent: '50',
  isWorkingPartner: true,
  remunerationPaid: '0',
  interestPaid: '0',
  interestRatePercent: '12',
  deedAuthorisesRemuneration: true,
  deedAuthorisesInterest: true,
  ...over,
});

const base = {
  bookDepreciation: '0',
  taxDepreciation: '0',
  otherAdditions: '0',
  otherDeductions: '0',
};

describe('s.40(b)(v) remuneration limit (A-121)', () => {
  const lim = (v: string): string => remunerationLimit(parseMoney(v)).toFixed(2);
  it('is 3,00,000 on a loss and up to a book profit of 3,33,333', () => {
    expect(lim('-100000')).toBe('300000.00');
    expect(lim('0')).toBe('300000.00');
    expect(lim('333333')).toBe('300000.00');
  });
  it('is 90% on the first 6 lakh and 60% above it', () => {
    expect(lim('400000')).toBe('360000.00');
    expect(lim('600000')).toBe('540000.00');
    expect(lim('1000000')).toBe('780000.00');
  });
});

describe('computeFirm', () => {
  it('adds remuneration back to book profit and taxes the rest at 30% plus cess', () => {
    // Net profit 8,00,000 after 7,00,000 remuneration: book profit 15,00,000, limit 10,80,000.
    const r = computeFirm({
      ...base,
      netProfitPerBooks: '800000',
      partners: [
        partner({ partnerKey: 'a', remunerationPaid: '400000' }),
        partner({ partnerKey: 'b', remunerationPaid: '300000' }),
      ],
    });
    expect(r.bookProfit).toBe('1500000.00');
    expect(r.remunerationLimit).toBe('1080000.00');
    expect(r.totalRemunerationAllowed).toBe('700000.00');
    expect(r.s40bDisallowed).toBe('0.00');
    expect(r.businessIncome).toBe('800000.00');
    expect(r.totalIncome).toBe('800000.00');
    expect(r.tax.totalTax).toBe('249600.00');
    expect(r.partners.map((p) => p.exemptShare)).toEqual(['400000.00', '400000.00']);
  });

  it('disallows remuneration above the limit pro rata', () => {
    const loss = computeFirm({
      ...base,
      netProfitPerBooks: '-200000',
      partners: [
        partner({ partnerKey: 'a', remunerationPaid: '300000' }),
        partner({ partnerKey: 'b', remunerationPaid: '200000' }),
      ],
    });
    // Book profit 3,00,000, limit 3,00,000, paid 5,00,000: 2,00,000 disallowed.
    expect(loss.bookProfit).toBe('300000.00');
    expect(loss.totalRemunerationAllowed).toBe('300000.00');
    expect(loss.s40bDisallowed).toBe('200000.00');
    expect(loss.partners.map((p) => p.remunerationAllowed)).toEqual(['180000.00', '120000.00']);
    expect(loss.businessIncome).toBe('0.00');
    expect(loss.totalIncome).toBe('0.00');
  });

  it('allows remuneration only to working partners with deed authority', () => {
    const r = computeFirm({
      ...base,
      netProfitPerBooks: '1000000',
      partners: [
        partner({ partnerKey: 'w', remunerationPaid: '200000' }),
        partner({ partnerKey: 'n', remunerationPaid: '100000', isWorkingPartner: false }),
      ],
    });
    expect(r.partners.map((p) => p.remunerationAllowed)).toEqual(['200000.00', '0.00']);
    expect(r.s40bDisallowed).toBe('100000.00');
    expect(r.businessIncome).toBe('1100000.00');
  });

  it('caps interest at 12% in proportion and disallows it without deed authority', () => {
    const r = computeFirm({
      ...base,
      netProfitPerBooks: '500000',
      partners: [
        partner({ partnerKey: 'a', interestPaid: '180000', interestRatePercent: '18' }),
        partner({ partnerKey: 'b', interestPaid: '50000', deedAuthorisesInterest: false }),
      ],
    });
    expect(r.partners[0]?.interestAllowed).toBe('120000.00');
    expect(r.partners[0]?.interestDisallowed).toBe('60000.00');
    expect(r.partners[1]?.interestAllowed).toBe('0.00');
    expect(r.s40bDisallowed).toBe('110000.00');
    expect(r.businessIncome).toBe('610000.00');
  });

  it('blocks rather than assuming when the deed or working-partner facts are unconfirmed', () => {
    const r = computeFirm({
      ...base,
      netProfitPerBooks: '500000',
      partners: [
        partner({
          partnerKey: 'a',
          remunerationPaid: '100000',
          interestPaid: '10000',
          isWorkingPartner: null,
          deedAuthorisesInterest: null,
        }),
        partner({ partnerKey: 'b' }),
      ],
    });
    expect(r.issues.map((i) => i.code).sort()).toEqual([
      'S40B_INTEREST_FACTS_UNCONFIRMED',
      'S40B_REMUNERATION_FACTS_UNCONFIRMED',
    ]);
    expect(r.issues.every((i) => i.severity === 'BLOCKER')).toBe(true);
  });

  it('blocks when shares do not add to 100 or there are no partners', () => {
    expect(computeFirm({ ...base, netProfitPerBooks: '1', partners: [] }).issues[0]?.code).toBe(
      'FIRM_NO_PARTNERS',
    );
    const r = computeFirm({
      ...base,
      netProfitPerBooks: '1',
      partners: [partner({ partnerKey: 'a', profitSharePercent: '60' })],
    });
    expect(r.issues[0]?.code).toBe('FIRM_SHARES_NOT_100');
  });

  it('applies surcharge above one crore with marginal relief', () => {
    const r = computeFirm({
      ...base,
      netProfitPerBooks: '10005000',
      partners: [partner({ partnerKey: 'a', profitSharePercent: '100' })],
    });
    expect(r.tax.marginalRelief).toBe('356680.00');
    expect(r.tax.surcharge).toBe('3500.00');
    expect(r.tax.totalTax).toBe('3125200.00');
  });

  it('rounds total income to ten rupees (s.288A)', () => {
    const r = computeFirm({
      ...base,
      netProfitPerBooks: '100004',
      partners: [partner({ partnerKey: 'a', profitSharePercent: '100' })],
    });
    expect(r.totalIncome).toBe('100000.00');
  });
});

describe('s.64 clubbing candidates (A-126)', () => {
  const firm = computeFirm({
    ...base,
    netProfitPerBooks: '1000000',
    partners: [
      partner({ partnerKey: 'h', profitSharePercent: '60', remunerationPaid: '100000' }),
      partner({ partnerKey: 'w', profitSharePercent: '10', remunerationPaid: '200000' }),
      partner({ partnerKey: 'm', profitSharePercent: '30', isWorkingPartner: false }),
    ],
  }).partners;

  it('flags a spouse when the other holds a substantial interest, in one direction only', () => {
    const c = clubbingCandidates(firm, [
      { partnerKey: 'w', relation: 'SPOUSE', linkedPartnerKey: 'h' },
    ]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({
      section: 's.64(1)(ii)',
      incomeOfPartnerKey: 'w',
      clubInWithKey: 'h',
      amountAtStake: '200000.00',
    });
  });

  it('flags a minor partner against the parent, and nothing for unlinked partners', () => {
    const c = clubbingCandidates(firm, [
      { partnerKey: 'm', relation: 'PARENT_OF_MINOR', linkedLabel: 'Parent client' },
    ]);
    expect(c).toHaveLength(1);
    expect(c[0]?.section).toBe('s.64(1A)');
    expect(clubbingCandidates(firm, [])).toEqual([]);
  });
});
