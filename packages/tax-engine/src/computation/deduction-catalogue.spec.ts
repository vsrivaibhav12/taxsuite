import { DEDUCTION_CODE_CATALOGUE, engineDeductionCode, findDeductionCode } from '@taxsuite/domain';
import { describe, expect, it } from 'vitest';

describe('deduction code catalogue', () => {
  it('has unique identifiers that satisfy the API provision-code format', () => {
    const internal = DEDUCTION_CODE_CATALOGUE.map((item) => item.internalCode);
    expect(new Set(internal).size).toBe(internal.length);
    for (const code of internal) expect(code).toMatch(/^[A-Za-z][A-Za-z0-9_.-]{1,63}$/);
  });

  it('maps every identifier to a unique alphanumeric engine code', () => {
    const engine = DEDUCTION_CODE_CATALOGUE.map((item) => item.engineCode);
    expect(new Set(engine).size).toBe(engine.length);
    for (const code of engine) expect(code).toMatch(/^[0-9A-Z]+$/);
  });

  it('resolves case-insensitively and normalises unknown values as before', () => {
    expect(findDeductionCode('sec_80ccd_1b')?.engineCode).toBe('80CCD1B');
    expect(engineDeductionCode('SEC_80D')).toBe('80D');
    expect(engineDeductionCode('80-d')).toBe('80D');
  });

  it('carries no limit, rate or eligibility data', () => {
    for (const item of DEDUCTION_CODE_CATALOGUE) {
      expect(Object.keys(item).sort()).toEqual(['engineCode', 'internalCode', 'label']);
    }
  });
});
