import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import {
  STATEMENT_LINES,
  defaultStatementLine,
  isStatementLine,
  type StatementLineCode,
} from './statement-lines';

/**
 * Form 3CD (statement of particulars under s.44AB, Rule 6G) drafted from the same confirmed trial
 * balance and the same business-income computation the ITR-3 uses, so nothing is typed twice.
 *
 * It is a DRAFT for a chartered accountant, not an audit report: the tax auditor reports, signs and
 * files (R11, R14). A clause the data cannot support is `NOT_AVAILABLE` with its reason; nothing is
 * zero-filled. The absence of an adjustment entry is not evidence of "nil", so a sub-item with no
 * entry is reported as not available, never as 0.00.
 *
 * Clause numbering and sub-item labels follow the Form 3CD as amended up to the 2024 revision, from
 * secondary sources only; the notified text was not read. ASSUMPTION_OWNER_UNVERIFIED (A-130).
 * Pure and deterministic (R6): decimal arithmetic, no clock, no I/O.
 */
export const FORM_3CD_NUMBERING_ASSUMPTION = 'ASSUMPTION_OWNER_UNVERIFIED';

export const FORM_3CD_NOTICE =
  'Draft particulars prepared from the books and the income computation for a chartered accountant to review. This is not a tax audit report: it is not signed, not certified and cannot be filed from here (Form 3CA/3CB and 3CD are furnished by the tax auditor on the e-filing portal).';

type BusinessBooks = NonNullable<
  NonNullable<TaxComputationOutput['selectedRegimeDetail']>['businessBooks']
>;

export type Form3cdClauseStatus = 'AVAILABLE' | 'PARTIAL' | 'NOT_AVAILABLE';

export interface Form3cdSource {
  kind: 'ADJUSTMENT' | 'RULE_PARAMETER' | 'LEDGER' | 'COMPUTATION';
  /** Disallowance code, rule parameter key, ledger name or computation line the figure comes from. */
  ref: string;
  detail?: string;
}

export interface Form3cdRow {
  /** Sub-item as numbered in the form, for example "21(d)". */
  code: string;
  label: string;
  /**
   * ENTERED: taken from an adjustment or the computation. REFERENCE: a ledger total shown for context
   * only, not a reported figure. NOT_AVAILABLE: the data cannot say (`amount` is then absent).
   */
  status: 'ENTERED' | 'REFERENCE' | 'NOT_AVAILABLE';
  amount?: string;
  /** Further columns of a tabular sub-item (clause 18), keyed by column label. */
  columns?: Record<string, string>;
  sources: Form3cdSource[];
  note?: string;
}

export interface Form3cdClause {
  number: number;
  title: string;
  /** Act section or rule the clause reports on. */
  provision: string;
  status: Form3cdClauseStatus;
  reason?: string;
  rows: Form3cdRow[];
}

export interface Form3cdUnplaced {
  section: string;
  label: string;
  direction: 'ADDITION' | 'DEDUCTION';
  amount: string;
  reason: string;
}

export interface Form3cdDraft {
  notice: string;
  numberingAssumption: typeof FORM_3CD_NUMBERING_ASSUMPTION;
  numberingNote: string;
  state: 'DRAFT' | 'NO_BOOKS_BUSINESS';
  books: {
    companyName: string;
    periodStart: string;
    periodEnd: string;
    snapshotSha256: string;
  } | null;
  clauses: Form3cdClause[];
  /** Adjustments entered in the computation that no clause above carries, so none is dropped silently. */
  unplaced: Form3cdUnplaced[];
}

const ZERO = parseMoney('0');
const money = (value: Decimal): string => formatDecimal(value);
const sum = (values: Decimal[]): Decimal => values.reduce((total, v) => total.plus(v), ZERO);

interface Entered {
  total: Decimal;
  sources: Form3cdSource[];
}

/** Adjustments of one section across the business lines, or undefined when none was entered. */
function adjustmentTotal(
  books: BusinessBooks,
  kind: 'additions' | 'deductions',
  section: string,
): Entered | undefined {
  const sources: Form3cdSource[] = [];
  const amounts: Decimal[] = [];
  for (const line of books.lines) {
    for (const entry of line[kind]) {
      if (entry.section !== section) continue;
      amounts.push(parseMoney(entry.amount));
      sources.push({
        kind: 'ADJUSTMENT',
        ref: section,
        detail: `${kind} entered on business item ${line.itemId}`,
      });
    }
  }
  return amounts.length === 0 ? undefined : { total: sum(amounts), sources };
}

function enteredRow(
  code: string,
  label: string,
  entered: Entered | undefined,
  missingReason: string,
  note?: string,
): Form3cdRow {
  if (!entered) {
    return { code, label, status: 'NOT_AVAILABLE', sources: [], note: missingReason };
  }
  return {
    code,
    label,
    status: 'ENTERED',
    amount: money(entered.total),
    sources: entered.sources,
    ...(note ? { note } : {}),
  };
}

const NOT_ENTERED =
  'No such adjustment is entered in the computation, and the books alone cannot show whether the amount is nil.';

function statusOf(rows: Form3cdRow[]): Form3cdClauseStatus {
  const reported = rows.filter((row) => row.status === 'ENTERED');
  if (reported.length === 0) return 'NOT_AVAILABLE';
  return reported.length === rows.filter((row) => row.status !== 'REFERENCE').length
    ? 'AVAILABLE'
    : 'PARTIAL';
}

function clause(
  number: number,
  title: string,
  provision: string,
  rows: Form3cdRow[],
  reason?: string,
): Form3cdClause {
  const status = statusOf(rows);
  return {
    number,
    title,
    provision,
    status,
    ...(status === 'AVAILABLE' ? {} : { reason: reason ?? NOT_ENTERED }),
    rows,
  };
}

/** Ledgers of the confirmed trial balance on the given statement lines, as reference rows. */
function ledgerReferences(
  input: TaxCaseInput | undefined,
  lines: readonly StatementLineCode[],
  code: string,
  label: string,
  note: string,
): Form3cdRow[] {
  if (!input?.books) return [];
  const rows: Form3cdRow[] = [];
  for (const ledger of input.books.ledgers) {
    const chosen = ledger.line ?? defaultStatementLine(ledger.tallyGroup, ledger.primaryGroup);
    if (!chosen || !isStatementLine(chosen) || !lines.includes(chosen)) continue;
    const amount = parseMoney(ledger.closingAmount);
    const normal = STATEMENT_LINES[chosen].side;
    // A balance on the side opposite the line's normal side reduces the line.
    const signed = ledger.closingSide === normal ? amount : amount.negated();
    rows.push({
      code,
      label: `${label}: ${ledger.ledgerName}`,
      status: 'REFERENCE',
      amount: money(signed),
      sources: [
        {
          kind: 'LEDGER',
          ref: ledger.ledgerName,
          detail: `statement line ${chosen}, closing ${ledger.closingSide}`,
        },
      ],
      note,
    });
  }
  return rows;
}

function percent(rate: string): string {
  return `${formatDecimal(parseMoney(rate).times(100))}%`;
}

function clause18(books: BusinessBooks, labels: Record<string, string>, input?: TaxCaseInput) {
  const rows: Form3cdRow[] = [];
  const blocks = books.lines.flatMap((line) => line.blocks.map((block) => ({ line, block })));
  for (const { line, block } of blocks) {
    rows.push({
      code: '18',
      label: labels[block.code] ?? block.code,
      status: 'ENTERED',
      amount: block.depreciation,
      columns: {
        'Rate of depreciation': percent(block.rate),
        'WDV at the start of the year': block.openingWdv,
        'Additions, used 180 days or more': block.additionsFull,
        'Additions, used fewer than 180 days': block.additionsHalf,
        'Consideration on sale': block.saleProceeds,
        'Depreciation allowable': block.depreciation,
        'WDV at the end of the year': block.closingWdv,
      },
      sources: [
        {
          kind: 'RULE_PARAMETER',
          ref: 'BP.DEPRECIATION.BLOCKS',
          detail: `block ${block.code}, rate ${percent(block.rate)}`,
        },
        { kind: 'COMPUTATION', ref: `business item ${line.itemId}`, detail: 'depreciationBlocks' },
      ],
    });
  }
  if (blocks.length > 0) {
    rows.push({
      code: '18 total',
      label: 'Total depreciation allowable under the Act',
      status: 'ENTERED',
      amount: money(sum(books.lines.map((line) => parseMoney(line.taxDepreciation)))),
      sources: [{ kind: 'COMPUTATION', ref: 'taxDepreciation' }],
      note: 'Additional depreciation (s.32(1)(iia)) is not computed in this release, so any claim is absent.',
    });
  }
  rows.push(
    ...ledgerReferences(
      input,
      ['PL_EXP_DEPRECIATION', 'PL_MFG_DEPRECIATION'],
      '18 (books)',
      'Depreciation charged in the books',
      'Reference only: replaced by the depreciation above in the income computation.',
    ),
  );
  if (blocks.length === 0) {
    rows.push({
      code: '18',
      label: 'Depreciation by block of assets',
      status: 'NOT_AVAILABLE',
      sources: [],
      note: 'No depreciation block is entered, and the trial balance carries no asset register.',
    });
  }
  return clause(
    18,
    'Depreciation allowable under the Income-tax Act, by asset or block of assets',
    's.32 and Rule 5 with Appendix I',
    rows,
    'No depreciation block is entered for the business.',
  );
}

/** Builds the draft; `input` supplies the books header and ledger references, and may be omitted. */
export function buildForm3cdDraft(args: {
  businessBooks: BusinessBooks | undefined;
  input?: TaxCaseInput;
  /** Block code to its description (rule parameter BP.DEPRECIATION.BLOCKS). */
  blockLabels?: Record<string, string>;
}): Form3cdDraft {
  const { businessBooks, input } = args;
  const labels = args.blockLabels ?? {};
  const header: Omit<Form3cdDraft, 'clauses' | 'unplaced' | 'state'> = {
    notice: FORM_3CD_NOTICE,
    numberingAssumption: FORM_3CD_NUMBERING_ASSUMPTION,
    numberingNote:
      'Clause numbers and sub-item labels follow the Form 3CD as amended to 2024, taken from secondary sources; the notified form text was not read. Confirm against the notified form before use.',
    books: input?.books
      ? {
          companyName: input.books.companyName,
          periodStart: input.books.periodStart,
          periodEnd: input.books.periodEnd,
          snapshotSha256: input.books.snapshotSha256,
        }
      : null,
  };
  if (!businessBooks || businessBooks.lines.length === 0) {
    return { ...header, state: 'NO_BOOKS_BUSINESS', clauses: [], unplaced: [] };
  }
  const books = businessBooks;
  const add = (section: string) => adjustmentTotal(books, 'additions', section);
  const less = (section: string) => adjustmentTotal(books, 'deductions', section);

  const clauses: Form3cdClause[] = [];
  clauses.push(clause18(books, labels, input));

  // Clause 19: amounts admissible under the deduction sections the engine carries.
  clauses.push(
    clause(
      19,
      'Amounts admissible under sections 32AC to 36 (deductions not charged in the books)',
      's.35, s.35AD',
      [
        enteredRow('19 s.35', 'Scientific research, s.35', less('S35'), NOT_ENTERED),
        enteredRow(
          '19 s.35AD',
          'Capital expenditure of a specified business, s.35AD',
          less('S35AD'),
          NOT_ENTERED,
        ),
        {
          code: '19 (rest)',
          label: 'Other admissible amounts listed in the clause',
          status: 'NOT_AVAILABLE',
          sources: [],
          note: 'Other sections of the clause are not carried by the engine.',
        },
      ],
    ),
  );

  // Clause 20: bonus or commission, and employee contributions under s.36(1)(va).
  clauses.push(
    clause(
      20,
      'Bonus or commission to employees; employee contributions to funds',
      's.36(1)(ii), s.36(1)(va)',
      [
        {
          code: '20(a)',
          label: 'Bonus or commission paid to employees out of profits or dividend, s.36(1)(ii)',
          status: 'NOT_AVAILABLE',
          sources: [],
          note: 'A bonus ledger does not show whether the sum was otherwise payable as profit or dividend; the ledger totals below are context only.',
        },
        ...ledgerReferences(
          input,
          ['PL_EXP_BONUS'],
          '20(a) books',
          'Bonus charged in the books',
          'Reference only, not a reported figure.',
        ),
        enteredRow(
          '20(b)',
          'Employee contributions not paid by the due date (amount disallowed), s.36(1)(va)',
          add('S36_1_VA'),
          NOT_ENTERED,
          'Only the disallowed amount is held. The form also asks the amount received, the due date and the payment date, which are not recorded.',
        ),
      ],
    ),
  );

  // Clause 21: amounts debited to the profit and loss account that the Act does not allow.
  const rest21 =
    'Not carried by the engine: s.40(a)(ii) to (v), s.40A(3A), s.40A(9), contingent liabilities and the s.36(1)(iii) proviso.';
  clauses.push(
    clause(
      21,
      'Amounts debited to the profit and loss account that are not deductible',
      's.37, s.40, s.40A, s.14A',
      [
        enteredRow(
          '21(a)',
          'Expenditure of a capital, personal or similar nature, s.37',
          add('S37'),
          NOT_ENTERED,
        ),
        enteredRow(
          '21(b)(A)',
          'Payment to a non-resident without tax deducted, s.40(a)(i)',
          add('S40A_I'),
          NOT_ENTERED,
        ),
        enteredRow(
          '21(b)(B)',
          'Payment to a resident without tax deducted, s.40(a)(ia)',
          add('S40A_IA'),
          NOT_ENTERED,
        ),
        enteredRow(
          '21(b)(C)',
          'Equalisation levy not paid, s.40(a)(ib)',
          add('S40A_IB'),
          NOT_ENTERED,
        ),
        enteredRow(
          '21(c)',
          'Partner remuneration and interest above the limit, s.40(b)',
          add('S40B'),
          NOT_ENTERED,
        ),
        enteredRow(
          '21(d)',
          'Cash payments above the limit, s.40A(3)',
          add('S40A_3'),
          NOT_ENTERED,
          'Per-payee details (name, PAN, nature, amount) are not held.',
        ),
        enteredRow(
          '21(e)',
          'Provision for gratuity not allowable, s.40A(7)',
          add('S40A_7'),
          NOT_ENTERED,
        ),
        enteredRow(
          '21(h)',
          'Expenditure relating to exempt income, s.14A',
          add('S14A'),
          NOT_ENTERED,
        ),
        {
          code: '21 (rest)',
          label: 'Other sub-items of the clause',
          status: 'NOT_AVAILABLE',
          sources: [],
          note: rest21,
        },
      ],
    ),
  );

  // Clause 22: interest under s.23 of the MSMED Act (and s.43B(h) disallowance, by corrigendum).
  clauses.push({
    number: 22,
    title: 'Interest inadmissible under s.23 of the MSMED Act, 2006',
    provision: 's.23 MSMED Act 2006; s.43B(h)',
    status: 'NOT_AVAILABLE',
    reason:
      'The books carry no payables ageing by supplier registration, and the computation has no s.43B(h) or MSMED interest adjustment. Not reported rather than shown as nil.',
    rows: [],
  });

  // Clause 23: related-person payments.
  clauses.push(
    clause(23, 'Payments to related persons under s.40A(2)(b)', 's.40A(2)(b)', [
      enteredRow(
        '23',
        'Excess of payment over fair value, s.40A(2)(b)',
        add('S40A_2B'),
        NOT_ENTERED,
        'The form asks for each person, relationship and nature of transaction; only the disallowed total is held.',
      ),
    ]),
  );

  // Clause 26: s.43B items.
  clauses.push(
    clause(26, 'Sums covered by s.43B', 's.43B', [
      enteredRow(
        '26(A)',
        'Liability of an earlier year allowed then and paid in this year',
        less('S43B_PAID'),
        NOT_ENTERED,
        'The split by clause of s.43B (tax, cess, bonus, leave encashment, interest on loans and so on) is not held.',
      ),
      enteredRow(
        '26(B)',
        'Liability of this year not paid by the due date for filing the return',
        add('S43B'),
        NOT_ENTERED,
        'The split by clause of s.43B is not held. Only the amount not paid by the due date is held, not the amount paid in time.',
      ),
    ]),
  );

  // Clause 34: TDS / TCS compliance.
  clauses.push({
    number: 34,
    title: 'Compliance with the provisions of tax deduction and collection at source',
    provision: 'Chapter XVII-B and XVII-BB, ss.200, 206C',
    status: 'NOT_AVAILABLE',
    reason:
      'The platform holds the tax deducted from this client, not the tax this client deducted or collected from others: there is no TAN-wise record of deductions, deposits or statements filed. Ledgers show no deduction ledger by section. The only related figure is the s.40(a)(ia) disallowance in clause 21(b)(B), which follows from non-deduction.',
    rows: [],
  });

  // Adjustments no clause above carries.
  const placedAdditions = new Set([
    'S37',
    'S40A_I',
    'S40A_IA',
    'S40A_IB',
    'S40B',
    'S40A_3',
    'S40A_7',
    'S14A',
    'S40A_2B',
    'S43B',
    'S36_1_VA',
  ]);
  const placedDeductions = new Set(['S35', 'S35AD', 'S43B_PAID']);
  const unplaced: Form3cdUnplaced[] = [];
  for (const line of books.lines) {
    for (const entry of line.additions) {
      if (!placedAdditions.has(entry.section)) {
        unplaced.push({
          section: entry.section,
          label: entry.section,
          direction: 'ADDITION',
          amount: entry.amount,
          reason: 'No clause of this draft carries this adjustment; the auditor places it.',
        });
      }
    }
    for (const entry of line.deductions) {
      if (!placedDeductions.has(entry.section)) {
        unplaced.push({
          section: entry.section,
          label: entry.section,
          direction: 'DEDUCTION',
          amount: entry.amount,
          reason: 'No clause of this draft carries this adjustment; the auditor places it.',
        });
      }
    }
  }
  return { ...header, state: 'DRAFT', clauses, unplaced };
}
