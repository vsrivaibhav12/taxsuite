import { DRAWER_AVAILABILITY, DRAWER_LABELS, parseNavCommand } from './canvas';
import { formatInr } from './format-inr';
import { parseEntry } from './quick-entry';

export interface CommandPreview {
  tone: 'ok' | 'warn';
  text: string;
}

const SECTION_LABELS: Readonly<Record<string, string>> = Object.freeze({
  salary: 'Salary & HRA',
  'other-sources': 'Other sources',
  deductions: 'Deductions',
  'taxes-credits': 'Taxes & credits',
});

/**
 * The translucent preview chip shown while typing in the command bar
 * (docs/design/03 §5). It only describes what Enter would do, using the same
 * parsers Enter uses, so the chip can never promise a write that Enter refuses.
 * Nothing is written here.
 */
export function previewCommand(
  raw: string,
  framework: string | null | undefined,
): CommandPreview | null {
  if (!raw.trim()) return null;

  const nav = parseNavCommand(raw);
  if (nav.kind === 'drawer') {
    const availability = DRAWER_AVAILABILITY[nav.drawer];
    return availability.ready
      ? { tone: 'ok', text: `Open ${DRAWER_LABELS[nav.drawer]}` }
      : { tone: 'warn', text: `${DRAWER_LABELS[nav.drawer]}: ${availability.reason}` };
  }
  if (nav.kind === 'section') {
    return { tone: 'ok', text: `Go to ${SECTION_LABELS[nav.sectionId] ?? nav.sectionId}` };
  }
  if (nav.kind === 'entry') {
    const entry = parseEntry(raw);
    if (!entry.ok) return { tone: 'warn', text: entry.reason };
    const { target, amount } = entry;
    if (target.kind === 'deduction' && framework === 'ACT_2025') {
      return {
        tone: 'warn',
        text: 'Deduction codes for the Income-tax Act, 2025 are not available yet.',
      };
    }
    const subject = target.kind === 'deduction' ? target.label : `${target.label} credit`;
    return {
      tone: 'ok',
      text: `Set ${subject} claimed → ${formatInr(amount, true)} (recorded as claimed, not confirmed)`,
    };
  }
  return { tone: 'warn', text: 'Command not recognised.' };
}
