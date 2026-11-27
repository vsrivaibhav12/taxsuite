import { describe, expect, it } from 'vitest';
import { checkPortalRules } from './portal-rules';

/** ITR-4 Category A rules from the V1.0 validation-rules document (presumptive income). */
const BALANCED = {
  SundryCreditors: 100,
  TotCapLiabilities: 100,
  Inventories: 60,
  CashInHand: 40,
  TotalAssets: 100,
};

function payload(bp: Record<string, unknown>, business: number) {
  return {
    ITR: {
      ITR4: {
        IncomeDeductions: { IncomeFromBusinessProf: business },
        ScheduleBP: { FinanclPartclrOfBusiness: BALANCED, ...bp },
      },
    },
  };
}

const rules = (p: unknown) => checkPortalRules(p).map((violation) => violation.rule);

describe('ITR-4 presumptive-income portal rules', () => {
  const good = {
    PersumptiveInc44AD: {
      GrsTotalTrnOver: 2500000,
      GrsTrnOverBank: 2000000,
      GrsTotalTrnOverInCash: 500000,
      GrsTrnOverAnyOthMode: 0,
      TotPersumptiveInc44AD: 160000,
    },
  };

  it('accepts income at or above 6% and 8% of the receipts', () => {
    expect(rules(payload(good, 160000))).toEqual([]);
    expect(
      rules(
        payload(
          { PersumptiveInc44AD: { ...good.PersumptiveInc44AD, TotPersumptiveInc44AD: 200000 } },
          200000,
        ),
      ),
    ).toEqual([]);
  });

  it('rejects income below the deemed rate (rule 7)', () => {
    expect(
      rules(
        payload(
          { PersumptiveInc44AD: { ...good.PersumptiveInc44AD, TotPersumptiveInc44AD: 150000 } },
          150000,
        ),
      ),
    ).toContain(7);
  });

  it('rejects business income that disagrees with Schedule BP (rule 2) or has no schedule (rule 1)', () => {
    expect(rules(payload(good, 170000))).toContain(2);
    expect(rules(payload({}, 100000))).toContain(1);
  });

  it('sends a turnover above Rs 2 crore with more than 5% cash to ITR-3 (rule 237)', () => {
    const big = {
      PersumptiveInc44AD: {
        GrsTotalTrnOver: 25000000,
        GrsTrnOverBank: 20000000,
        GrsTotalTrnOverInCash: 5000000,
        GrsTrnOverAnyOthMode: 0,
        TotPersumptiveInc44AD: 2200000,
      },
    };
    expect(rules(payload(big, 2200000))).toContain(237);
  });

  it('checks s.44ADA at 50% (rule 14) and the 44AE minimum per vehicle (rule 144)', () => {
    expect(
      rules(
        payload(
          {
            PersumptiveInc44ADA: {
              GrsReceipt: 1000000,
              GrsTrnOverBank44ADA: 1000000,
              GrsTotalTrnOverInCash44ADA: 0,
              GrsTrnOverAnyOthMode44ADA: 0,
              TotPersumptiveInc44ADA: 400000,
            },
          },
          400000,
        ),
      ),
    ).toContain(14);
    expect(
      rules(
        payload(
          {
            PersumptiveInc44AE: {
              TotPersumInc44AE: 50000,
              TotalPersumptiveInc: 50000,
              IncChargeableUnderBus: 50000,
            },
            GoodsDtlsUs44AE: [
              {
                RegNumberGoodsCarriage: 'KA01',
                OwnedLeasedHiredFlag: 'OWN',
                TonnageCapacity: 16,
                HoldingPeriod: 12,
                PresumptiveIncome: 50000,
              },
            ],
          },
          50000,
        ),
      ),
    ).toContain(144);
  });
});

describe('ITR-4 financial particulars (rules 3, 4, 139)', () => {
  const ad = {
    PersumptiveInc44AD: {
      GrsTotalTrnOver: 2500000,
      GrsTrnOverBank: 2000000,
      GrsTotalTrnOverInCash: 500000,
      GrsTrnOverAnyOthMode: 0,
      TotPersumptiveInc44AD: 160000,
    },
  };

  it('requires the particulars when turnover is reported (rule 139)', () => {
    expect(rules(payload({ ...ad, FinanclPartclrOfBusiness: undefined }, 160000))).toContain(139);
  });

  it('checks the totals against the lines (rules 3 and 4)', () => {
    const fin = {
      SundryCreditors: 100,
      TotCapLiabilities: 100,
      Inventories: 60,
      CashInHand: 40,
      TotalAssets: 100,
    };
    expect(rules(payload({ ...ad, FinanclPartclrOfBusiness: fin }, 160000))).toEqual([]);
    const bad = { ...fin, TotCapLiabilities: 90, TotalAssets: 95 };
    expect(rules(payload({ ...ad, FinanclPartclrOfBusiness: bad }, 160000))).toEqual(
      expect.arrayContaining([3, 4]),
    );
  });
});
