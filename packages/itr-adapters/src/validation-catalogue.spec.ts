import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPortalRules } from './portal-rules';
import { PORTAL_ARITHMETIC_BUSINESS_RULE } from './portal-rules-business';
import {
  ITR1_IMPLEMENTED_SERIALS,
  ITR1_SERIAL_BUSINESS_RULES,
  ITR1_VALIDATION_CATALOGUE,
  ITR4_IMPLEMENTED_SERIALS,
  ITR4_SERIAL_BUSINESS_RULES,
  ITR4_VALIDATION_CATALOGUE,
  catalogueCoverage,
  type ValidationCatalogue,
} from './validation-catalogue';

const FORMS_DIR = path.resolve(
  __dirname,
  '../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27',
);

function contiguous(catalogue: ValidationCatalogue, category: 'A' | 'B' | 'D'): boolean {
  return catalogue.entries
    .filter((entry) => entry.category === category)
    .every((entry, index) => entry.serial === index + 1);
}

describe('validation catalogue', () => {
  it('lists every printed serial of the ITR-1 document', () => {
    expect(ITR1_VALIDATION_CATALOGUE.counts).toEqual({ A: 339, B: 9, D: 1 });
    expect(ITR1_VALIDATION_CATALOGUE.entries).toHaveLength(349);
    for (const category of ['A', 'B', 'D'] as const) {
      expect(contiguous(ITR1_VALIDATION_CATALOGUE, category)).toBe(true);
    }
  });

  it('lists every printed serial of the ITR-4 document', () => {
    expect(ITR4_VALIDATION_CATALOGUE.counts).toEqual({ A: 399, B: 13, D: 2 });
    for (const category of ['A', 'B', 'D'] as const) {
      expect(contiguous(ITR4_VALIDATION_CATALOGUE, category)).toBe(true);
    }
  });

  it('pins the catalogue to the archived PDF bytes', () => {
    for (const [catalogue, folder, file] of [
      [ITR1_VALIDATION_CATALOGUE, 'ITR_1', 'ITR-1_Validation_Rules_AY_2026-27_V1.0.pdf'],
      [ITR4_VALIDATION_CATALOGUE, 'ITR_4', 'ITR-4_Validation_Rules_AY_2026-27_V1.0.pdf'],
    ] as const) {
      const bytes = readFileSync(path.join(FORMS_DIR, folder, file));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(catalogue.sourceSha256);
    }
  });

  it('records a page and some wording for every entry', () => {
    for (const catalogue of [ITR1_VALIDATION_CATALOGUE, ITR4_VALIDATION_CATALOGUE]) {
      for (const entry of catalogue.entries) {
        expect(entry.page).toBeGreaterThan(4);
        expect(entry.text.length).toBeGreaterThan(5);
      }
    }
  });

  it('reads known rules at their printed serial', () => {
    const text = (serial: number) =>
      ITR1_VALIDATION_CATALOGUE.entries.find(
        (entry) => entry.category === 'A' && entry.serial === serial,
      )?.text;
    expect(text(168)).toContain('Professional tax');
    expect(text(339)).toContain('Secondary address');
    expect(text(29)).toContain('Agriculture');
  });
});

describe('per-serial business rules', () => {
  it('implements only serials that exist in the catalogue', () => {
    const serials = new Set(
      ITR1_VALIDATION_CATALOGUE.entries.filter((e) => e.category === 'A').map((e) => e.serial),
    );
    for (const serial of ITR1_IMPLEMENTED_SERIALS) expect(serials.has(serial)).toBe(true);
    expect(new Set(ITR1_IMPLEMENTED_SERIALS).size).toBe(ITR1_IMPLEMENTED_SERIALS.length);
  });

  it('reports coverage and the uncovered serials', () => {
    const coverage = catalogueCoverage('ITR-1');
    expect(coverage.implementedA).toHaveLength(ITR1_IMPLEMENTED_SERIALS.length);
    expect(coverage.implementedA.length + coverage.uncoveredA.length).toBe(339);
    expect(coverage.uncoveredA).toContain(339);
  });

  it('every serial reported by the checker is an implemented, catalogued serial', () => {
    const payload = {
      ITR: {
        ITR1: {
          FilingStatus: { OptOutNewTaxRegime: 'N' },
          ITR1_IncomeDeductions: {
            GrossSalary: 1000000,
            NetSalary: 1000000,
            DeductionUs16ia: 75000,
            ProfessionalTaxUs16iii: 5000,
            DeductionUs16: 99999,
            IncomeFromSal: 1,
            GrossTotIncome: 2,
            DeductUndChapVIA: { Section80C: 900000, TotalChapVIADeductions: 3 },
            TotalIncome: 4,
          },
          ITR1_TaxComputation: { TotalTaxPayable: 1, Rebate87A: 9, EducationCess: 7 },
        },
      },
    };
    const emitted = new Set(checkPortalRules(payload, { tolerance: 0 }).map((v) => v.rule));
    expect(emitted.size).toBeGreaterThan(0);
    for (const serial of emitted) expect(ITR1_IMPLEMENTED_SERIALS).toContain(serial);
  });

  it('splitting by serial yields the same findings as the single arithmetic rule', () => {
    const payload = {
      ITR: {
        ITR1: {
          FilingStatus: { OptOutNewTaxRegime: 'Y' },
          ITR1_IncomeDeductions: {
            GrossSalary: 500000,
            NetSalary: 500000,
            DeductionUs16ia: 75000,
            ProfessionalTaxUs16iii: 2500,
            DeductionUs16: 1,
            IncomeFromSal: 7,
            GrossTotIncome: 9,
            DeductUndChapVIA: { TotalChapVIADeductions: 0 },
            TotalIncome: 11,
          },
          ITR1_TaxComputation: { TotalTaxPayable: 3 },
        },
      },
    };
    const context = { formCode: 'ITR-1' } as never;
    const whole = PORTAL_ARITHMETIC_BUSINESS_RULE.evaluate(payload, context);
    const split = ITR1_SERIAL_BUSINESS_RULES.flatMap((rule) => rule.evaluate(payload, context));
    const key = (issue: { code: string; path?: string | undefined }) =>
      `${issue.code}@${issue.path}`;
    expect(split.map(key).sort()).toEqual(whole.map(key).sort());
    expect(whole.length).toBeGreaterThan(0);
  });

  it('does not run ITR-1 serials against another form', () => {
    for (const rule of ITR1_SERIAL_BUSINESS_RULES) {
      expect(rule.evaluate({}, { formCode: 'ITR-4' } as never)).toEqual([]);
    }
  });
});

describe('ITR-4 per-serial business rules', () => {
  const bad = {
    ITR: {
      ITR4: {
        IncomeDeductions: { IncomeFromBusinessProf: 100000 },
        ScheduleBP: {
          FinanclPartclrOfBusiness: {
            SundryCreditors: 100,
            TotCapLiabilities: 100,
            Inventories: 60,
            CashInHand: 40,
            TotalAssets: 900,
          },
          PersumptiveInc44AD: {
            GrsTotalTrnOver: 2500000,
            GrsTrnOverBank: 2000000,
            GrsTotalTrnOverInCash: 500000,
            GrsTrnOverAnyOthMode: 0,
            TotPersumptiveInc44AD: 100000,
          },
        },
      },
    },
  };

  it('implements only serials that exist in the ITR-4 catalogue', () => {
    const serials = new Set(
      ITR4_VALIDATION_CATALOGUE.entries.filter((e) => e.category === 'A').map((e) => e.serial),
    );
    for (const serial of ITR4_IMPLEMENTED_SERIALS) expect(serials.has(serial)).toBe(true);
    expect(new Set(ITR4_IMPLEMENTED_SERIALS).size).toBe(ITR4_IMPLEMENTED_SERIALS.length);
    const coverage = catalogueCoverage('ITR-4');
    expect(coverage.implementedA.length + coverage.uncoveredA.length).toBe(399);
    expect(coverage.implementedA.length).toBe(ITR4_IMPLEMENTED_SERIALS.length);
  });

  it('every serial the checker reports for ITR-4 is implemented and catalogued', () => {
    const emitted = checkPortalRules(bad).map((violation) => violation.rule);
    expect(emitted.length).toBeGreaterThan(0);
    for (const serial of emitted) expect(ITR4_IMPLEMENTED_SERIALS).toContain(serial);
  });

  it('splitting by serial yields the same findings as the whole checker', () => {
    const context = { formCode: 'ITR-4' } as never;
    const split = ITR4_SERIAL_BUSINESS_RULES.flatMap((rule) => rule.evaluate(bad, context));
    const whole = checkPortalRules(bad);
    expect(split.map((issue) => issue.code).sort()).toEqual(
      whole.map((violation) => `PORTAL_RULE_${violation.rule}`).sort(),
    );
  });

  it('does not run ITR-4 serials against another form', () => {
    for (const rule of ITR4_SERIAL_BUSINESS_RULES) {
      expect(rule.evaluate(bad, { formCode: 'ITR-1' } as never)).toEqual([]);
    }
  });
});
