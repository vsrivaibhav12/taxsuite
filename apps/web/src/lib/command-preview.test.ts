import { describe, expect, it } from 'vitest';
import { previewCommand } from './command-preview';

describe('previewCommand', () => {
  it('says nothing for empty input', () => {
    expect(previewCommand('  ', 'ACT_1961')).toBeNull();
  });
  it('previews navigation and flags drawers with no backing API', () => {
    expect(previewCommand('portal', 'ACT_1961')).toEqual({ tone: 'ok', text: 'Open Portal JSON' });
    expect(previewCommand('salary', 'ACT_1961')).toEqual({
      tone: 'ok',
      text: 'Go to Salary & HRA',
    });
    expect(previewCommand('books', 'ACT_1961')?.tone).toBe('warn');
  });
  it('previews an entry with the exact amount and the not-confirmed caveat', () => {
    const preview = previewCommand('80d 25k', 'ACT_1961');
    expect(preview?.tone).toBe('ok');
    expect(preview?.text).toContain('80D');
    expect(preview?.text).toContain('₹25,000.00');
    expect(preview?.text).toContain('not confirmed');
  });
  it('never promises a write that Enter would refuse', () => {
    expect(previewCommand('80d 25k', 'ACT_2025')?.tone).toBe('warn');
    expect(previewCommand('rent 40k/mo', 'ACT_1961')?.tone).toBe('warn');
    expect(previewCommand('80c lots', 'ACT_1961')?.tone).toBe('warn');
    expect(previewCommand('zzz', 'ACT_1961')).toEqual({
      tone: 'warn',
      text: 'Command not recognised.',
    });
  });
  it('accepts credit commands', () => {
    expect(previewCommand('adv 1.5l', 'ACT_1961')?.text).toContain('₹1,50,000.00');
  });
});
