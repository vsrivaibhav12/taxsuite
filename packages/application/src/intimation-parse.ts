import { maskPan, normaliseAssessmentYear } from './import-identity';

/**
 * Deterministic, pure reader for a forwarded Income Tax Department e-mail (.eml), its
 * attached text, or text already extracted from a PDF. It touches no database, network,
 * clock or filesystem.
 *
 * R12: everything returned is a PROPOSAL. Each field carries the source snippet it came
 * from and a confidence. A field that cannot be read stays null and is listed in
 * `unreadable`; nothing is guessed, defaulted or inferred from another field.
 *
 * ASSUMPTION_OWNER_UNVERIFIED: the layouts below (label wording, the two-column
 * "as per return / as per intimation" table, DIN shape) were written from the general
 * form of CPC communications and tested only on synthetic samples. No real notice was
 * available. Treat every extraction as unconfirmed until a preparer has compared it
 * with the source document.
 */
export const INTIMATION_PARSER_VERSION = '1.0.0';

export type IntimationKind =
  | 'INTIMATION_143_1'
  | 'DEFECTIVE_RETURN_139_9'
  | 'NOTICE_148A'
  | 'UNKNOWN';

export type IntimationSourceKind = 'EML' | 'TEXT' | 'PDF';

export interface IntimationField<T> {
  value: T | null;
  /** The single source line the value came from, with any PAN masked. */
  snippet: string | null;
  confidence: number;
}

export interface IntimationLine {
  /** Stable code; for 143(1) rows it names the engine figure it is compared with. */
  code: string;
  label: string;
  /** "As per return of income" column, decimal string, null when not read. */
  filed: string | null;
  /** "As per intimation / department" figure, decimal string, null when not read. */
  computed: string | null;
  snippet: string;
  confidence: number;
}

export interface IntimationOutcome {
  kind: 'DEMAND' | 'REFUND' | 'NIL';
  /** Always non-negative; the kind carries the direction. */
  amount: string;
  snippet: string;
  confidence: number;
}

export interface IntimationProposal {
  parserVersion: string;
  /** Always unconfirmed: a preparer must confirm before anything relies on it. */
  status: 'PROPOSAL_UNCONFIRMED';
  source: {
    kind: IntimationSourceKind;
    filename: string | null;
    emailDate: string | null;
    emailSubject: string | null;
    emailFrom: string | null;
  };
  noticeKind: IntimationField<IntimationKind>;
  section: IntimationField<string>;
  assessmentYear: IntimationField<string>;
  noticeDate: IntimationField<string>;
  responseDueDate: IntimationField<string>;
  din: IntimationField<string>;
  referenceNumber: IntimationField<string>;
  /** Masked to the last four characters; the raw PAN never leaves the parser result. */
  panMasked: IntimationField<string>;
  outcome: IntimationOutcome | null;
  lines: IntimationLine[];
  /** Field names that could not be read (or were ambiguous). */
  unreadable: string[];
  warnings: string[];
}

export interface ParsedIntimation {
  proposal: IntimationProposal;
  /** Raw PAN for transient fingerprint matching only. Never store, log or return it. */
  pan: string | null;
}

export interface IntimationSourceMeta {
  kind: IntimationSourceKind;
  filename?: string | null;
  emailDate?: string | null;
  emailSubject?: string | null;
  emailFrom?: string | null;
}

// ---------- amounts and dates -------------------------------------------------------

const AMOUNT_TOKEN = String.raw`(?:\(-\)\s*|-\s*)?(?:Rs\.?|INR|₹)?\s*\d[\d,]*(?:\.\d{1,2})?|\bnil\b`;

/** Parses an Indian-formatted amount to a two-decimal string, or null. */
export function parseIndianAmount(raw: string): string | null {
  const text = raw.trim();
  if (/^nil$/i.test(text)) return '0.00';
  const negative = /^(\(-\)|-)/.test(text);
  const digits = text.replace(/^(\(-\)|-)\s*/, '').replace(/^(Rs\.?|INR|₹)\s*/i, '');
  if (!/^\d[\d,]*(\.\d{1,2})?$/.test(digits)) return null;
  const [whole = '0', frac = ''] = digits.replace(/,/g, '').split('.');
  const wholeNormal = whole.replace(/^0+(?=\d)/, '');
  const value = `${wholeNormal}.${frac.padEnd(2, '0')}`;
  return negative && value !== '0.00' ? `-${value}` : value;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function isoOrNull(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy, "12 March 2026", "12-Mar-2026". Day-first, never month-first. */
export function parseDateText(text: string): string | null {
  const numeric = /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\b/.exec(text);
  if (numeric) return isoOrNull(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));
  const named = /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/]+([A-Za-z]{3,9})\.?,?[\s\-/]+(\d{4})\b/.exec(text);
  if (named) {
    const month = MONTHS[(named[2] as string).slice(0, 3).toLowerCase()];
    if (month) return isoOrNull(Number(named[3]), month, Number(named[1]));
  }
  return null;
}

// ---------- text helpers ------------------------------------------------------------

const PAN_PATTERN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;

function maskPansIn(text: string): string {
  return text.replace(PAN_PATTERN, (pan) => maskPan(pan));
}

function snippetOf(line: string): string {
  const compact = maskPansIn(line.replace(/\s+/g, ' ').trim());
  return compact.length > 200 ? `${compact.slice(0, 197)}...` : compact;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, '  ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#8377;|&rupee;/gi, '₹');
}

function normaliseText(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[   ]/g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''));
}

function emptyField<T>(): IntimationField<T> {
  return { value: null, snippet: null, confidence: 0 };
}

function field<T>(value: T, line: string, confidence: number): IntimationField<T> {
  return { value, snippet: snippetOf(line), confidence };
}

// ---------- section / kind ----------------------------------------------------------

const KIND_PATTERNS: Array<{ kind: IntimationKind; pattern: RegExp }> = [
  { kind: 'INTIMATION_143_1', pattern: /\b143\s*\(\s*1\s*\)/i },
  { kind: 'DEFECTIVE_RETURN_139_9', pattern: /\b139\s*\(\s*9\s*\)/i },
  { kind: 'NOTICE_148A', pattern: /\b148\s*A\b/i },
];

function detectKind(
  lines: string[],
  subject: string | null,
): { kind: IntimationField<IntimationKind>; section: IntimationField<string>; ambiguous: boolean } {
  const kindsIn = (text: string) =>
    KIND_PATTERNS.filter((entry) => entry.pattern.test(text)).map((entry) => entry.kind);
  const all = [...new Set(kindsIn(lines.join('\n')))];
  let chosen: IntimationKind | null = null;
  let sourceLine = '';
  let confidence = 0.9;
  if (all.length === 1) {
    chosen = all[0] as IntimationKind;
  } else if (all.length > 1) {
    const fromSubject = subject ? [...new Set(kindsIn(subject))] : [];
    if (fromSubject.length === 1) {
      chosen = fromSubject[0] as IntimationKind;
      sourceLine = subject as string;
      confidence = 0.75;
    }
  }
  if (!chosen) {
    return { kind: emptyField(), section: emptyField(), ambiguous: all.length > 1 };
  }
  const entry = KIND_PATTERNS.find((candidate) => candidate.kind === chosen) as (typeof KIND_PATTERNS)[number];
  if (!sourceLine) sourceLine = lines.find((line) => entry.pattern.test(line)) ?? '';
  let section: string;
  if (chosen === 'INTIMATION_143_1') section = '143(1)';
  else if (chosen === 'DEFECTIVE_RETURN_139_9') section = '139(9)';
  else {
    const sub = /148\s*A\s*\(\s*([a-d])\s*\)/i.exec(lines.join('\n'));
    section = sub ? `148A(${(sub[1] as string).toLowerCase()})` : '148A';
  }
  return {
    kind: field(chosen, sourceLine, confidence),
    section: field(section, sourceLine, confidence),
    ambiguous: false,
  };
}

// ---------- identifiers -------------------------------------------------------------

const ID_TOKEN = String.raw`([A-Za-z0-9][A-Za-z0-9/\-()._]{5,59})`;

function readIdentifier(
  lines: string[],
  labels: RegExp,
): IntimationField<string> {
  for (const line of lines) {
    const match = new RegExp(`${labels.source}\\s*(?:no\\.?|number)?\\s*[:\\-]?\\s*${ID_TOKEN}`, 'i').exec(line);
    if (!match) continue;
    const token = (match[1] as string).replace(/[.,;]+$/, '');
    if ((token.match(/\d/g) ?? []).length >= 6) return field(token, line, 0.9);
  }
  return emptyField();
}

function readAssessmentYear(lines: string[]): { value: IntimationField<string>; ambiguous: boolean } {
  const found = new Map<string, string>();
  const pattern = /(?:\bA\.?\s?Y\.?|assessment\s+year)\s*[:\-]?\s*(\d{4}\s*[-–/]\s*\d{2,4})/gi;
  for (const line of lines) {
    for (const match of line.matchAll(pattern)) {
      const ay = normaliseAssessmentYear(match[1]);
      if (ay && !found.has(ay)) found.set(ay, line);
    }
  }
  if (found.size === 1) {
    const [[ay, line]] = [...found.entries()] as [[string, string]];
    return { value: field(ay, line, 0.9), ambiguous: false };
  }
  return { value: emptyField(), ambiguous: found.size > 1 };
}

function readLabelledDate(lines: string[], label: RegExp): IntimationField<string> {
  for (const line of lines) {
    const match = new RegExp(`${label.source}\\s*[:\\-]?\\s*(.{6,40})`, 'i').exec(line);
    if (!match) continue;
    const iso = parseDateText(match[1] as string);
    if (iso) return field(iso, line, 0.85);
  }
  return emptyField();
}

function readPan(lines: string[]): { pan: string | null; field: IntimationField<string>; ambiguous: boolean } {
  const found = new Map<string, string>();
  for (const line of lines) {
    for (const match of line.matchAll(PAN_PATTERN)) {
      if (!found.has(match[0])) found.set(match[0], line);
    }
  }
  if (found.size === 1) {
    const [[pan, line]] = [...found.entries()] as [[string, string]];
    return { pan, field: field(maskPan(pan), line, 0.9), ambiguous: false };
  }
  return { pan: null, field: emptyField(), ambiguous: found.size > 1 };
}

// ---------- 143(1) comparison table -------------------------------------------------

interface RowDefinition {
  code: string;
  label: string;
  matches: (lower: string) => boolean;
}

/** Codes are the engine figures the diff compares against (see intimation-diff.ts). */
const ROWS_143_1: RowDefinition[] = [
  { code: 'GROSS_TOTAL_INCOME', label: 'Gross total income', matches: (l) => /gross\s+total\s+income/.test(l) },
  {
    code: 'DEDUCTIONS_VI_A',
    label: 'Deductions under Chapter VI-A',
    matches: (l) => /(deductions?\s+(under\s+)?chapter\s+vi-?\s?a|total\s+deductions)/.test(l),
  },
  {
    code: 'TOTAL_INCOME',
    label: 'Total income',
    matches: (l) => /total\s+income/.test(l) && !/gross\s+total|tax\s+on|rounded/.test(l),
  },
  { code: 'TAX_ON_TOTAL_INCOME', label: 'Tax on total income', matches: (l) => /tax\s+on\s+total\s+income/.test(l) },
  { code: 'REBATE', label: 'Rebate', matches: (l) => /rebate/.test(l) },
  { code: 'SURCHARGE', label: 'Surcharge', matches: (l) => /surcharge/.test(l) },
  { code: 'CESS', label: 'Health and education cess', matches: (l) => /\bcess\b/.test(l) },
  { code: 'INTEREST_234A', label: 'Interest u/s 234A', matches: (l) => /234\s?a\b/.test(l) },
  { code: 'INTEREST_234B', label: 'Interest u/s 234B', matches: (l) => /234\s?b\b/.test(l) },
  { code: 'INTEREST_234C', label: 'Interest u/s 234C', matches: (l) => /234\s?c\b/.test(l) },
  { code: 'FEE_234F', label: 'Fee u/s 234F', matches: (l) => /234\s?f\b/.test(l) },
  {
    code: 'TOTAL_TAX_INTEREST_FEE',
    label: 'Total tax, interest and fee payable',
    matches: (l) => /total\s+tax,?\s+interest(\s+and\s+fee)?\s+payable/.test(l),
  },
  {
    code: 'TAXES_PAID',
    label: 'Taxes paid',
    matches: (l) => /(total\s+)?(prepaid\s+)?taxes\s+paid|total\s+tax\s+paid/.test(l),
  },
];

function amountsOnLine(line: string): string[] {
  // Skip digits that belong to a label such as "section 234A" or "A.Y. 2025-26".
  const tail = line.replace(/\b234\s?[A-F]\b/gi, ' ').replace(/\b\d{4}\s*[-/]\s*\d{2,4}\b/g, ' ');
  const out: string[] = [];
  for (const match of tail.matchAll(new RegExp(AMOUNT_TOKEN, 'gi'))) {
    const value = parseIndianAmount(match[0]);
    if (value !== null) out.push(value);
  }
  return out;
}

function readComparisonRows(lines: string[], unreadable: string[], warnings: string[]): IntimationLine[] {
  // Column order comes from a header naming both columns; without one it is not assumed.
  let filedFirst: boolean | null = null;
  let headerLine = '';
  for (const line of lines) {
    const lower = line.toLowerCase();
    const filedAt = lower.search(/as\s+per\s+(the\s+)?(return|itr|filed)/);
    const computedAt = lower.search(/as\s+per\s+(the\s+)?(intimation|143|department|cpc)/);
    if (filedAt >= 0 && computedAt >= 0) {
      filedFirst = filedAt < computedAt;
      headerLine = line;
      break;
    }
  }
  if (filedFirst === null) {
    warnings.push('No header naming the "as per return" and "as per intimation" columns was found; two-figure rows were not assigned to columns.');
  }
  const rows: IntimationLine[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (!line.trim() || line === headerLine) continue;
    const def = ROWS_143_1.find((row) => !seen.has(row.code) && row.matches(lower));
    if (!def) continue;
    const amounts = amountsOnLine(line);
    if (amounts.length === 2 && filedFirst !== null) {
      const [first, second] = amounts as [string, string];
      rows.push({
        code: def.code,
        label: def.label,
        filed: filedFirst ? first : second,
        computed: filedFirst ? second : first,
        snippet: snippetOf(line),
        confidence: 0.8,
      });
      seen.add(def.code);
    } else if (amounts.length > 0) {
      unreadable.push(`${def.label}: row has ${amounts.length} figure(s) but the columns could not be identified`);
      seen.add(def.code);
    }
  }
  return rows;
}

function readOutcome(lines: string[]): IntimationOutcome | null {
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (/no\s+demand/.test(lower) && /no\s+refund/.test(lower)) {
      return { kind: 'NIL', amount: '0.00', snippet: snippetOf(line), confidence: 0.85 };
    }
  }
  for (const line of lines) {
    const lower = line.toLowerCase();
    const isRefund = /refund(able)?/.test(lower) && !/no\s+refund/.test(lower);
    const isDemand = /(demand|payable)/.test(lower) && !/no\s+demand|total\s+tax/.test(lower);
    if (isRefund === isDemand) continue; // neither, or both: do not guess the direction
    if (!/(net|amount|determined|refund|demand)/.test(lower)) continue;
    const amounts = amountsOnLine(line);
    if (amounts.length !== 1) continue;
    const amount = (amounts[0] as string).replace(/^-/, '');
    return { kind: isRefund ? 'REFUND' : 'DEMAND', amount, snippet: snippetOf(line), confidence: 0.8 };
  }
  return null;
}

// ---------- 139(9) and 148A ---------------------------------------------------------

function readDefects(lines: string[]): IntimationLine[] {
  const start = lines.findIndex((line) => /defect/i.test(line) && /(following|listed|below|noticed|:)/i.test(line));
  if (start < 0) return [];
  const out: IntimationLine[] = [];
  for (const line of lines.slice(start + 1)) {
    const item = /^\s*(?:\(?(\d{1,2})[.)]|[-*•])\s+(.{4,300})$/.exec(line);
    if (item) {
      out.push({
        code: `DEFECT_${item[1] ?? out.length + 1}`,
        label: snippetOf(item[2] as string),
        filed: null,
        computed: null,
        snippet: snippetOf(line),
        confidence: 0.8,
      });
    } else if (out.length > 0 && /^\s*$/.test(line)) {
      break;
    }
  }
  return out;
}

function readEscapedIncome(lines: string[]): IntimationLine[] {
  const rupee = String.raw`(?:Rs\.?|INR|₹)\s*(\d[\d,]*(?:\.\d{1,2})?)`;
  const patterns = [
    new RegExp(String.raw`(?:escaped|escapement)[^.
]{0,100}?${rupee}`, 'i'),
    new RegExp(String.raw`${rupee}[^.
]{0,80}?(?:has|have|had)?\s*escaped`, 'i'),
  ];
  for (const line of lines) {
    for (const pattern of patterns) {
      const match = pattern.exec(line);
      const amount = match ? parseIndianAmount(match[1] as string) : null;
      if (amount) {
        return [
          {
            code: 'ESCAPED_INCOME_ALLEGED',
            label: 'Income alleged to have escaped assessment',
            filed: null,
            computed: amount,
            snippet: snippetOf(line),
            confidence: 0.75,
          },
        ];
      }
    }
  }
  return [];
}

function readResponseDue(lines: string[]): IntimationField<string> {
  for (const line of lines) {
    const match = /(?:on\s+or\s+before|latest\s+by|not\s+later\s+than|due\s+date)\s*[:\-]?\s*(.{6,40})/i.exec(line);
    if (!match) continue;
    const iso = parseDateText(match[1] as string);
    if (iso) return field(iso, line, 0.8);
  }
  return emptyField();
}

// ---------- entry point -------------------------------------------------------------

/** AY labels `YYYY-YY`; the Income-tax Act, 1961 governs assessment years up to 2026-27. */
export function isFramework1961Ay(ay: string): boolean {
  return Number(ay.slice(0, 4)) <= 2026;
}

export function parseIntimationText(text: string, meta: IntimationSourceMeta): ParsedIntimation {
  const lines = normaliseText(text);
  const unreadable: string[] = [];
  const warnings: string[] = [];

  const kindResult = detectKind(lines, meta.emailSubject ?? null);
  if (kindResult.kind.value === null) {
    unreadable.push(kindResult.ambiguous ? 'noticeKind (several sections mentioned; not guessed)' : 'noticeKind');
    unreadable.push('section');
  }
  const ay = readAssessmentYear(lines);
  if (ay.value.value === null) unreadable.push(ay.ambiguous ? 'assessmentYear (several found; not guessed)' : 'assessmentYear');
  const pan = readPan(lines);
  if (pan.field.value === null) unreadable.push(pan.ambiguous ? 'pan (several found; not guessed)' : 'pan');

  const din = readIdentifier(lines, /\bDIN\b/);
  if (din.value === null) unreadable.push('din');
  const reference = readIdentifier(lines, /(?:communication\s+reference|notice\s+reference|reference|CRN|notice\s+(?:no|number))/);
  if (reference.value === null) unreadable.push('referenceNumber');

  let noticeDate = readLabelledDate(lines, /(?:date\s+of\s+(?:issue|intimation|notice)|dated|date)/);
  if (noticeDate.value === null && meta.emailDate) {
    const iso = parseDateText(meta.emailDate) ?? (/^\d{4}-\d{2}-\d{2}/.test(meta.emailDate) ? meta.emailDate.slice(0, 10) : null);
    if (iso) {
      noticeDate = { value: iso, snippet: 'E-mail Date header (not the notice date)', confidence: 0.5 };
      warnings.push('Notice date was not found in the text; the e-mail Date header is shown at low confidence.');
    }
  }
  if (noticeDate.value === null) unreadable.push('noticeDate');
  const responseDue = readResponseDue(lines);

  const kind = kindResult.kind.value;
  let outputLines: IntimationLine[] = [];
  let outcome: IntimationOutcome | null = null;
  if (kind === 'INTIMATION_143_1') {
    outputLines = readComparisonRows(lines, unreadable, warnings);
    outcome = readOutcome(lines);
    if (outcome === null) unreadable.push('demand or refund amount');
    if (outputLines.length === 0) unreadable.push('computation line items');
  } else if (kind === 'DEFECTIVE_RETURN_139_9') {
    outputLines = readDefects(lines);
    if (outputLines.length === 0) unreadable.push('defect list');
  } else if (kind === 'NOTICE_148A') {
    outputLines = readEscapedIncome(lines);
  }

  const from = meta.emailFrom ?? null;
  if (meta.kind === 'EML') {
    if (from === null) warnings.push('The e-mail has no From header; its origin cannot be assessed.');
    else if (!/@([a-z0-9-]+\.)*(incometax\.gov\.in|incometaxindia\.gov\.in|gov\.in)\b/i.test(from)) {
      warnings.push('The sender is not a gov.in address. Check the notice against the portal before relying on it; sender authenticity (SPF/DKIM) was not verified.');
    }
  }
  if (ay.value.value && !isFramework1961Ay(ay.value.value)) {
    warnings.push(`Assessment year ${ay.value.value} is outside the Income-tax Act, 1961 framework this parser's section references assume.`);
  }

  return {
    pan: pan.pan,
    proposal: {
      parserVersion: INTIMATION_PARSER_VERSION,
      status: 'PROPOSAL_UNCONFIRMED',
      source: {
        kind: meta.kind,
        filename: meta.filename ?? null,
        emailDate: meta.emailDate ?? null,
        emailSubject: meta.emailSubject ? maskPansIn(meta.emailSubject) : null,
        emailFrom: from,
      },
      noticeKind: kindResult.kind,
      section: kindResult.section,
      assessmentYear: ay.value,
      noticeDate,
      responseDueDate: responseDue,
      din,
      referenceNumber: reference,
      panMasked: pan.field,
      outcome,
      lines: outputLines,
      unreadable,
      warnings,
    },
  };
}
