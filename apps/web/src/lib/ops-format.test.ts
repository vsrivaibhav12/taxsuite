import { describe, expect, it } from 'vitest';
import { OPS_TABS, billingStatusLabel, billingStatusTone, sumAmounts } from './ops-format';

describe('OPS_TABS', () => {
  it('keeps the statutory advance-tax calendar and the client link disabled with reasons', () => {
    const advtax = OPS_TABS.find((tab) => tab.id === 'advtax');
    const clientLink = OPS_TABS.find((tab) => tab.id === 'client-link');
    expect(advtax?.disabledReason).toContain('LEGAL_SOURCE_REQUIRED');
    expect(clientLink?.disabledReason).toContain('R14');
    expect(OPS_TABS.find((tab) => tab.id === 'billing')?.disabledReason).toBeNull();
    expect(OPS_TABS.find((tab) => tab.id === 'registers')?.disabledReason).toBeNull();
    expect(OPS_TABS.find((tab) => tab.id === 'governance')?.disabledReason).toBeNull();
  });
});

describe('sumAmounts', () => {
  it('sums decimal strings exactly, without floats', () => {
    expect(sumAmounts(['0.10', '0.20'])).toBe('0.30');
    expect(sumAmounts(['999999999999.99', '0.01'])).toBe('1000000000000.00');
    expect(sumAmounts(['100', '200.5', '0.05'])).toBe('300.55');
    expect(sumAmounts([])).toBe('0.00');
  });
  it('skips anything that is not an exact paise value', () => {
    expect(sumAmounts(['12.345', 'abc', '10.00'])).toBe('10.00');
  });
});

describe('billing status presentation', () => {
  it('maps statuses to tones and labels', () => {
    expect(billingStatusTone('COLLECTED')).toBe('ok');
    expect(billingStatusTone('WRITTEN_OFF')).toBe('bad');
    expect(billingStatusTone('PARTIALLY_COLLECTED')).toBe('amb');
    expect(billingStatusTone('QUOTED')).toBe('none');
    expect(billingStatusLabel('PARTIALLY_COLLECTED')).toBe('partially collected');
  });
});
