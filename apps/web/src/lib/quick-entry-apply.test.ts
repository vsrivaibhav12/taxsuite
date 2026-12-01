import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyQuickEntry } from './quick-entry-apply';

const base = { caseId: 'c1', locked: false, deductions: [], credits: [], income: [] };

afterEach(() => vi.restoreAllMocks());

describe('applyQuickEntry guards', () => {
  it('never applies Act 1961 deduction codes to an Act 2025 case', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const result = await applyQuickEntry('80d 25k', { ...base, framework: 'ACT_2025' });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Act 1961 section codes are not applied');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a locked case without a request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const result = await applyQuickEntry('80c 150000', {
      ...base,
      framework: 'ACT_1961',
      locked: true,
    });
    expect(result).toMatchObject({ ok: false });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses commands without a safe write path without a request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const result = await applyQuickEntry('rent 40k/mo', { ...base, framework: 'ACT_1961' });
    expect(result).toMatchObject({ ok: false });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
