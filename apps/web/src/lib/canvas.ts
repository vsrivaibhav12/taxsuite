import type { components } from '@taxsuite/api-client';

export type IncomeHead = components['schemas']['IncomeHead'];

/** Drawers of the single-canvas workspace. `ais` docks beside the sheet; the rest slide over it. */
export type DrawerId =
  'ais' | 'queue' | 'notices' | 'portal' | 'review' | 'explain' | 'books' | 'ops';

export const DRAWER_MODE: Readonly<Record<DrawerId, 'split' | 'wide'>> = Object.freeze({
  ais: 'split',
  queue: 'wide',
  notices: 'wide',
  portal: 'wide',
  review: 'wide',
  explain: 'wide',
  books: 'wide',
  ops: 'wide',
});

/** Drawers whose backing API exists in api/openapi.yaml. The rest are shown disabled, never mocked. */
export const DRAWER_AVAILABILITY: Readonly<Record<DrawerId, { ready: boolean; reason: string }>> =
  Object.freeze({
    ais: { ready: true, reason: '' },
    queue: { ready: true, reason: '' },
    notices: { ready: false, reason: 'No notice (143(1)) endpoint exists in the API yet.' },
    portal: { ready: true, reason: '' },
    review: { ready: true, reason: '' },
    explain: { ready: true, reason: '' },
    books: { ready: false, reason: 'No books/Tally/3CD endpoint exists in the API yet.' },
    ops: { ready: false, reason: 'No practice-operations endpoint exists in the API yet.' },
  });

export const DRAWER_LABELS: Readonly<Record<DrawerId, string>> = Object.freeze({
  ais: 'AIS / Docs',
  queue: 'Queue',
  notices: 'Notices',
  portal: 'Portal JSON',
  review: 'Review & Sign',
  explain: 'Explain',
  books: 'Books & 3CD',
  ops: 'Ops',
});

export interface AnchorSection {
  id: string;
  label: string;
  /** Statutory head accent key, when the section is an income head. */
  head?: 'sal' | 'biz' | 'hp' | 'cg' | 'oth';
}

const ALWAYS_BEFORE: AnchorSection[] = [
  { id: 'assessee', label: 'Assessee' },
  { id: 'salary', label: 'Salary & HRA', head: 'sal' },
];
const ALWAYS_AFTER: AnchorSection[] = [
  { id: 'other-sources', label: 'Other sources', head: 'oth' },
  { id: 'elections', label: 'Regime & elections' },
  { id: 'deductions', label: 'Chapter VI-A' },
  { id: 'taxes-credits', label: 'Taxes & credits' },
];

const CONDITIONAL: ReadonlyArray<{ head: IncomeHead; section: AnchorSection }> = [
  {
    head: 'HOUSE_PROPERTY',
    section: { id: 'house-property', label: 'House property', head: 'hp' },
  },
  {
    head: 'CAPITAL_GAINS',
    section: { id: 'capital-gains', label: 'Capital gains', head: 'cg' },
  },
  {
    head: 'BUSINESS_PROFESSION',
    section: { id: 'business', label: 'Business & 3CD', head: 'biz' },
  },
];

/**
 * Sections shown in the anchor strip. Conditional heads render only when the
 * case setup (recorded by the preparer) lists them; nothing is inferred.
 */
export function anchorSections(
  heads: readonly IncomeHead[] | null | undefined,
  options: { showLosses?: boolean } = {},
): AnchorSection[] {
  const enabled = new Set(heads ?? []);
  const conditional = CONDITIONAL.filter((entry) => enabled.has(entry.head)).map(
    (entry) => entry.section,
  );
  const losses: AnchorSection[] = options.showLosses
    ? [{ id: 'losses', label: 'Losses & set-off' }]
    : [];
  return [...ALWAYS_BEFORE, ...conditional, ...losses, ...ALWAYS_AFTER];
}

/** Human label for a conditional income head, for quick-add buttons. */
export const CONDITIONAL_HEAD_LABELS: Readonly<Partial<Record<IncomeHead, string>>> = Object.freeze(
  {
    HOUSE_PROPERTY: 'House property',
    CAPITAL_GAINS: 'Capital gains',
    BUSINESS_PROFESSION: 'Business & profession',
  },
);

/** Conditional heads not yet recorded in the case setup, in display order. */
export function addableHeads(heads: readonly IncomeHead[] | null | undefined): IncomeHead[] {
  const enabled = new Set(heads ?? []);
  return CONDITIONAL.filter((entry) => !enabled.has(entry.head)).map((entry) => entry.head);
}

export type NavCommand =
  | { kind: 'drawer'; drawer: DrawerId }
  | { kind: 'section'; sectionId: string }
  | { kind: 'entry' }
  | { kind: 'none' };

const DRAWER_WORDS: Readonly<Record<string, DrawerId>> = Object.freeze({
  ais: 'ais',
  docs: 'ais',
  queue: 'queue',
  notices: 'notices',
  portal: 'portal',
  json: 'portal',
  review: 'review',
  sign: 'review',
  explain: 'explain',
  books: 'books',
  '3cd': 'books',
  ops: 'ops',
});

const SECTION_WORDS: Readonly<Record<string, string>> = Object.freeze({
  salary: 'salary',
  hra: 'salary',
  other: 'other-sources',
  deductions: 'deductions',
  taxes: 'taxes-credits',
  credits: 'taxes-credits',
});

const ENTRY_PATTERN =
  /^(basic|da|hra|special|spec|rent|80c|80d|80tta|80ttb|80ccd1b|80ccd2|nps|empnps|fd|sb|tds|adv)\s+\S/i;

/**
 * Navigation half of the Quick-Entry grammar. Value-writing commands are
 * recognised but never executed here: they report `entry` so the UI can say
 * they are not wired yet instead of silently dropping them.
 */
export function parseNavCommand(raw: string): NavCommand {
  const text = raw.trim().toLowerCase();
  if (!text) return { kind: 'none' };
  if (ENTRY_PATTERN.test(text)) return { kind: 'entry' };
  const word = text.split(/\s+/)[0] ?? '';
  const drawer = DRAWER_WORDS[word];
  if (drawer) return { kind: 'drawer', drawer };
  const section = SECTION_WORDS[word];
  if (section) return { kind: 'section', sectionId: section };
  return { kind: 'none' };
}

const SECTION_READINESS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  assessee: ['profile', 'case-setup', 'case-details'],
  salary: ['income', 'documents', 'facts'],
  'other-sources': ['income'],
  elections: ['elections'],
  deductions: ['deductions'],
  'taxes-credits': ['credits'],
});

export type SectionTone = 'bad' | 'amb' | 'ok';

/**
 * Status dot for an anchor-strip entry, derived only from the server's readiness
 * items. A section the server did not mention reads as ok; no item means nothing is pending.
 */
export function sectionTone(
  sectionId: string,
  items:
    | ReadonlyArray<{ section: string; classification: string; workState?: string | null }>
    | null
    | undefined,
): SectionTone | null {
  if (!items) return null;
  const sections = SECTION_READINESS[sectionId] ?? [];
  const relevant = items.filter((item) => sections.includes(item.section));
  if (relevant.some((item) => item.classification === 'BLOCKING')) return 'bad';
  if (
    relevant.some(
      (item) => item.classification === 'REVIEW_REQUIRED' || item.classification === 'WARNING',
    )
  )
    return 'amb';
  // Work that has not started is not done; never show it as green.
  if (relevant.some((item) => item.workState === 'NOT_STARTED')) return 'amb';
  return 'ok';
}

export type ReadinessTarget =
  { kind: 'section'; sectionId: string } | { kind: 'drawer'; drawer: DrawerId };

/**
 * Where a readiness item should take the preparer on the canvas. Entry sections
 * jump to their sheet card; evidence, run and approval sections open the drawer
 * that holds them. A section with no home on the canvas returns null so the item
 * stays plain text instead of linking somewhere misleading.
 */
export function readinessTarget(section: string): ReadinessTarget | null {
  switch (section) {
    case 'profile':
    case 'case-setup':
    case 'case-details':
      return { kind: 'section', sectionId: 'assessee' };
    case 'income':
      return { kind: 'section', sectionId: 'salary' };
    case 'elections':
      return { kind: 'section', sectionId: 'elections' };
    case 'deductions':
      return { kind: 'section', sectionId: 'deductions' };
    case 'credits':
      return { kind: 'section', sectionId: 'taxes-credits' };
    case 'documents':
    case 'facts':
    case 'reconciliations':
      return { kind: 'drawer', drawer: 'ais' };
    case 'runs':
      return { kind: 'drawer', drawer: 'explain' };
    case 'approval':
      return { kind: 'drawer', drawer: 'review' };
    default:
      return null;
  }
}
