/**
 * Quick-Entry grammar for the canvas command bar (docs/design/03 §5). Amounts are
 * parsed with BigInt cents, never floating point (R6): `1.5l` becomes `150000.00`
 * and `40k/mo` becomes `480000.00`. A value that would not be an exact number of
 * paise is rejected rather than rounded.
 */
export type EntryTarget =
  | { kind: 'deduction'; provisionCode: string; label: string }
  | { kind: 'credit'; creditType: 'TDS' | 'ADVANCE_TAX'; label: string }
  | {
      kind: 'income';
      /** SALARY writes a salary item; the others write an Other Sources item of that category. */
      source: 'SALARY' | 'SAVINGS_ACCOUNT_INTEREST' | 'FIXED_DEPOSIT_INTEREST' | 'DIVIDEND';
      label: string;
    };

export type EntryParse =
  { ok: true; target: EntryTarget; amount: string } | { ok: false; reason: string };

const DEDUCTIONS: Readonly<Record<string, EntryTarget>> = Object.freeze({
  '80c': { kind: 'deduction', provisionCode: 'SEC_80C', label: '80C' },
  '80d': { kind: 'deduction', provisionCode: 'SEC_80D', label: '80D' },
  '80tta': { kind: 'deduction', provisionCode: 'SEC_80TTA', label: '80TTA' },
  '80ttb': { kind: 'deduction', provisionCode: 'SEC_80TTB', label: '80TTB' },
  nps: { kind: 'deduction', provisionCode: 'SEC_80CCD_1B', label: '80CCD(1B)' },
  '80ccd1b': { kind: 'deduction', provisionCode: 'SEC_80CCD_1B', label: '80CCD(1B)' },
  '80ccd2': { kind: 'deduction', provisionCode: 'SEC_80CCD_2', label: '80CCD(2)' },
  empnps: { kind: 'deduction', provisionCode: 'SEC_80CCD_2', label: '80CCD(2)' },
});

const CREDITS: Readonly<Record<string, EntryTarget>> = Object.freeze({
  tds: { kind: 'credit', creditType: 'TDS', label: 'TDS' },
  adv: { kind: 'credit', creditType: 'ADVANCE_TAX', label: 'Advance tax' },
});

const INCOME: Readonly<Record<string, EntryTarget>> = Object.freeze({
  sal: { kind: 'income', source: 'SALARY', label: 'Gross salary' },
  sb: { kind: 'income', source: 'SAVINGS_ACCOUNT_INTEREST', label: 'Savings interest' },
  fd: { kind: 'income', source: 'FIXED_DEPOSIT_INTEREST', label: 'Fixed deposit interest' },
  div: { kind: 'income', source: 'DIVIDEND', label: 'Dividends' },
});

/** Recognised grammar that has no safe write path yet. */
const UNSUPPORTED = new Set(['basic', 'da', 'hra', 'special', 'spec', 'rent']);

const MULTIPLIER: Readonly<Record<string, bigint>> = Object.freeze({
  '': 1n,
  k: 1000n,
  l: 100000n,
  lac: 100000n,
  lakh: 100000n,
  cr: 10000000n,
});

const AMOUNT = /^(\d[\d,]*)(?:\.(\d+))?\s*(k|l|lac|lakh|cr)?\s*(\/m|\/mo|pm)?$/i;

/** Parses an amount to a two-decimal string, or null when it is not an exact paise value. */
export function parseAmount(raw: string): string | null {
  const match = AMOUNT.exec(raw.trim().toLowerCase());
  if (!match) return null;
  const integer = (match[1] ?? '').replaceAll(',', '');
  const fraction = match[2] ?? '';
  const multiplier = (MULTIPLIER[match[3] ?? ''] ?? 1n) * (match[4] ? 12n : 1n);
  const scale = 10n ** BigInt(fraction.length);
  const scaled = BigInt(integer + fraction) * multiplier * 100n;
  if (scaled % scale !== 0n) return null;
  const cents = scaled / scale;
  const whole = cents / 100n;
  const paise = (cents % 100n).toString().padStart(2, '0');
  return `${whole}.${paise}`;
}

/**
 * `resolve` turns the amount text into a two-decimal string; the default understands shorthand
 * only. The canvas passes a resolver that also evaluates `=` expressions.
 */
export function parseEntry(
  raw: string,
  resolve: (text: string) => string | null = parseAmount,
): EntryParse {
  const text = raw.trim();
  const space = text.search(/\s/);
  if (space < 0) return { ok: false, reason: 'Enter a value after the command.' };
  const word = text.slice(0, space).toLowerCase();
  const amount = resolve(text.slice(space + 1));
  if (UNSUPPORTED.has(word)) {
    return {
      ok: false,
      reason: `"${word}" has no safe write path yet: salary components are not stored separately. Enter gross salary with "sal" or edit the salary section. Nothing was changed.`,
    };
  }
  if (word === 'hp') {
    return {
      ok: false,
      reason:
        '"hp" has no safe write path yet: house property needs rent, municipal tax and interest, so enter it in the House property section. Nothing was changed.',
    };
  }
  const target = DEDUCTIONS[word] ?? CREDITS[word] ?? INCOME[word];
  if (!target) return { ok: false, reason: 'Command not recognised. Nothing was changed.' };
  if (amount === null) {
    return {
      ok: false,
      reason:
        'Amount not understood. Use 25000, 25k, 1.5l, 1.2cr, 40k/mo or =12000*12. Nothing was changed.',
    };
  }
  return { ok: true, target, amount };
}
