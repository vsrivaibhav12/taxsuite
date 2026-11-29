import type { IncomeItem, TaxCaseInput, UUID } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

const ZERO = parseMoney('0');
const HALF = parseMoney('0.5');

/** Business and profession income on regular books of account (items with details.scheme BOOKS). */
export const BOOKS_SCHEME = 'BOOKS';

/** Amounts the books deducted that the Act does not allow, added back to the book profit. */
const ADDITION_SECTIONS: Record<string, string> = {
  S36_1_VA: 's.36(1)(va) employee contributions paid after the due date',
  S37: 's.37 expenditure not wholly for the business (personal, penalties, CSR)',
  S40A_I: 's.40(a)(i) payment to a non-resident without tax deducted',
  S40A_IA: 's.40(a)(ia) payment to a resident without tax deducted',
  S40A_IB: 's.40(a)(ib) equalisation levy not paid',
  S40A_2B: 's.40A(2)(b) excessive payment to a related person',
  S40A_3: 's.40A(3) cash payment above the limit',
  S40A_7: 's.40A(7) provision for gratuity not allowed',
  S40B: 's.40(b) partner remuneration or interest above the limit',
  S43B: 's.43B statutory dues unpaid by the due date for filing',
  S14A: 's.14A expenditure on exempt income',
  OTHER_DISALLOWED: 'other disallowance named in the note',
};

/** Amounts the books did not deduct that the Act allows. */
const DEDUCTION_SECTIONS: Record<string, string> = {
  S43B_PAID: 's.43B dues of an earlier year paid in this year',
  S40A_IA_PAID: 's.40(a)(ia) tax paid after deduction, for an earlier year',
  S35: 's.35 scientific research expenditure',
  S35AD: 's.35AD capital expenditure of a specified business',
  OTHER_ALLOWED: 'other allowance named in the note',
};

export interface BooksAdjustment {
  section: string;
  label: string;
  amount: Decimal;
}

export interface DepreciationBlock {
  code: string;
  label: string;
  rate: Decimal;
  openingWdv: Decimal;
  additionsFull: Decimal;
  additionsHalf: Decimal;
  saleProceeds: Decimal;
  depreciation: Decimal;
  closingWdv: Decimal;
}

export interface BooksLine {
  itemId: UUID;
  natureOfBusiness: string;
  speculative: boolean;
  netProfitPerBooks: Decimal;
  additions: BooksAdjustment[];
  deductions: BooksAdjustment[];
  bookDepreciation: Decimal;
  blocks: DepreciationBlock[];
  taxDepreciation: Decimal;
  /** Business income (or loss, when negative) after every adjustment and depreciation. */
  income: Decimal;
  /** Income before depreciation, for the unabsorbed-depreciation test (s.32(2)). */
  incomeBeforeDepreciation: Decimal;
}

export interface BooksComputation {
  lines: BooksLine[];
  /** Sum of every line, speculative included; negative when the books show a loss. */
  income: Decimal;
  speculativeIncome: Decimal;
  nonSpeculativeIncome: Decimal;
  sourceItemIds: UUID[];
}

const EMPTY: BooksComputation = {
  lines: [],
  income: ZERO,
  speculativeIncome: ZERO,
  nonSpeculativeIncome: ZERO,
  sourceItemIds: [],
};

function detailMoney(item: IncomeItem, key: string, issues: IssueCollector): Decimal {
  const raw = item.details[key];
  if (raw === undefined || raw === null || raw === '') return ZERO;
  if (typeof raw !== 'string') {
    issues.blocker(
      'INVALID_INPUT_AMOUNT',
      `incomeItems[${item.id}].details.${key} must be a decimal string`,
      `incomeItems[${item.id}].details.${key}`,
    );
    return ZERO;
  }
  return safeMoney(raw, `incomeItems[${item.id}].details.${key}`, issues);
}

function recordMoney(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issues: IssueCollector,
): Decimal {
  const raw = record[key];
  if (raw === undefined || raw === null || raw === '') return ZERO;
  if (typeof raw !== 'string') {
    issues.blocker(
      'INVALID_INPUT_AMOUNT',
      `${path}.${key} must be a decimal string`,
      `${path}.${key}`,
    );
    return ZERO;
  }
  return safeMoney(raw, `${path}.${key}`, issues);
}

function adjustments(
  item: IncomeItem,
  key: 'additions' | 'deductions',
  sections: Record<string, string>,
  issues: IssueCollector,
): BooksAdjustment[] {
  const raw = item.details[key];
  if (raw === undefined || raw === null) return [];
  const path = `incomeItems[${item.id}].details.${key}`;
  if (!Array.isArray(raw)) {
    issues.blocker('INVALID_INPUT_AMOUNT', `${path} must be a list`, path);
    return [];
  }
  const out: BooksAdjustment[] = [];
  raw.forEach((entry, index) => {
    const record = (entry ?? {}) as Record<string, unknown>;
    const entryPath = `${path}[${index}]`;
    const section = String(record['section'] ?? '');
    const label = sections[section];
    if (label === undefined) {
      issues.blocker(
        'BOOKS_ADJUSTMENT_UNKNOWN',
        `${entryPath}.section "${section}" is not one of ${Object.keys(sections).join(', ')}`,
        `${entryPath}.section`,
      );
      return;
    }
    const amount = recordMoney(record, 'amount', entryPath, issues);
    if (amount.isNegative()) {
      issues.blocker('INVALID_INPUT_AMOUNT', `${entryPath}.amount cannot be negative`, entryPath);
      return;
    }
    out.push({ section, label, amount });
  });
  return out;
}

function depreciationBlocks(
  item: IncomeItem,
  reader: RuleParameterReader,
  issues: IssueCollector,
): DepreciationBlock[] {
  const raw = item.details['depreciationBlocks'];
  if (raw === undefined || raw === null) return [];
  const path = `incomeItems[${item.id}].details.depreciationBlocks`;
  if (!Array.isArray(raw)) {
    issues.blocker('INVALID_INPUT_AMOUNT', `${path} must be a list`, path);
    return [];
  }
  const rates = new Map(
    reader
      .objects('BP.DEPRECIATION.BLOCKS')
      .map((row) => [
        String(row['code']),
        { label: String(row['label']), rate: parseMoney(String(row['rate'])) },
      ]),
  );
  const out: DepreciationBlock[] = [];
  const seen = new Set<string>();
  raw.forEach((entry, index) => {
    const record = (entry ?? {}) as Record<string, unknown>;
    const entryPath = `${path}[${index}]`;
    const code = String(record['code'] ?? '');
    const block = rates.get(code);
    if (!block) {
      issues.blocker(
        'DEPRECIATION_BLOCK_UNKNOWN',
        `${entryPath}.code "${code}" is not a block of assets in this release (${[...rates.keys()].join(', ')})`,
        `${entryPath}.code`,
      );
      return;
    }
    if (seen.has(code)) {
      issues.blocker(
        'DEPRECIATION_BLOCK_DUPLICATE',
        `${entryPath}: block ${code} is entered twice; enter each block once`,
        entryPath,
      );
      return;
    }
    seen.add(code);
    const openingWdv = recordMoney(record, 'openingWdv', entryPath, issues);
    const additionsFull = recordMoney(record, 'additionsFull', entryPath, issues);
    const additionsHalf = recordMoney(record, 'additionsHalf', entryPath, issues);
    const saleProceeds = recordMoney(record, 'saleProceeds', entryPath, issues);
    if (
      [openingWdv, additionsFull, additionsHalf, saleProceeds].some((value) => value.isNegative())
    ) {
      issues.blocker('INVALID_INPUT_AMOUNT', `${entryPath}: amounts cannot be negative`, entryPath);
      return;
    }
    // s.32(1)(ii): sales reduce the block first. An asset used for fewer than 180 days in the
    // year earns half the rate, so a sale reduces the full-rate base before the half-rate one.
    let fullBase = openingWdv.plus(additionsFull);
    let halfBase = additionsHalf;
    let remaining = saleProceeds;
    const fromFull = remaining.lessThan(fullBase) ? remaining : fullBase;
    fullBase = fullBase.minus(fromFull);
    remaining = remaining.minus(fromFull);
    const fromHalf = remaining.lessThan(halfBase) ? remaining : halfBase;
    halfBase = halfBase.minus(fromHalf);
    remaining = remaining.minus(fromHalf);
    if (remaining.greaterThan(ZERO)) {
      issues.blocker(
        'BLOCK_NEGATIVE_WDV_SECTION_50',
        `${entryPath}: sale proceeds exceed the block by ${formatDecimal(remaining)}; the excess is a short-term capital gain under s.50 and is not computed here`,
        entryPath,
      );
      return;
    }
    const depreciation = fullBase.times(block.rate).plus(halfBase.times(block.rate).times(HALF));
    out.push({
      code,
      label: block.label,
      rate: block.rate,
      openingWdv,
      additionsFull,
      additionsHalf,
      saleProceeds,
      depreciation,
      closingWdv: openingWdv
        .plus(additionsFull)
        .plus(additionsHalf)
        .minus(saleProceeds)
        .minus(depreciation),
    });
  });
  return out;
}

/**
 * Business and profession income on regular books of account (ss.28 to 43C): book profit, plus
 * disallowances, less allowances, with the book depreciation replaced by the depreciation of s.32
 * on each block of assets (s.43(6)). A loss comes out negative; its set-off and carry-forward are
 * the caller's concern. Assumptions A-090 and A-091, owner-unverified.
 */
export function computeBooksIncome(args: {
  input: TaxCaseInput;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): BooksComputation {
  const { input, reader, trace, issues } = args;
  const items = input.incomeItems.filter(
    (item) => item.headCode === 'BUSINESS_PROFESSION' && item.details['scheme'] === BOOKS_SCHEME,
  );
  if (items.length === 0) return EMPTY;

  const lines: BooksLine[] = [];
  for (const item of items) {
    const path = `incomeItems[${item.id}]`;
    const natureOfBusiness = String(item.details['natureOfBusiness'] ?? '').trim();
    if (!natureOfBusiness) {
      issues.blocker(
        'BUSINESS_NATURE_REQUIRED',
        `business item ${item.id} needs details.natureOfBusiness (the business or profession code)`,
        `${path}.details.natureOfBusiness`,
      );
    }
    if (item.details['netProfitPerBooks'] === undefined) {
      issues.blocker(
        'BOOKS_PROFIT_REQUIRED',
        `business item ${item.id} needs details.netProfitPerBooks (negative for a loss)`,
        `${path}.details.netProfitPerBooks`,
      );
      continue;
    }
    const netProfitPerBooks = detailMoney(item, 'netProfitPerBooks', issues);
    const bookDepreciation = detailMoney(item, 'bookDepreciation', issues);
    const additions = adjustments(item, 'additions', ADDITION_SECTIONS, issues);
    const deductions = adjustments(item, 'deductions', DEDUCTION_SECTIONS, issues);
    const blocks = depreciationBlocks(item, reader, issues);
    const added = additions.reduce((sum, line) => sum.plus(line.amount), ZERO);
    const allowed = deductions.reduce((sum, line) => sum.plus(line.amount), ZERO);
    const taxDepreciation = blocks.reduce((sum, block) => sum.plus(block.depreciation), ZERO);
    const incomeBeforeDepreciation = netProfitPerBooks
      .plus(bookDepreciation)
      .plus(added)
      .minus(allowed);
    const income = incomeBeforeDepreciation.minus(taxDepreciation);
    const speculative = item.details['speculative'] === true;
    lines.push({
      itemId: item.id,
      natureOfBusiness,
      speculative,
      netProfitPerBooks,
      additions,
      deductions,
      bookDepreciation,
      blocks,
      taxDepreciation,
      income,
      incomeBeforeDepreciation,
    });
    const code = `BP.BOOKS.${item.id}`;
    trace.add({
      lineCode: `${code}.PROFIT`,
      label: `Book profit${speculative ? ' (speculative business)' : ''}`,
      amount: formatDecimal(netProfitPerBooks),
      method: 'net profit per the profit and loss account',
      legalProvision: 'ss.28, 29, 30-43D',
      sourceFactIds: [item.id],
      explanation: 'Starting point: the profit shown by the books of account.',
    });
    for (const line of additions) {
      trace.add({
        lineCode: `${code}.ADD.${line.section}`,
        label: `Add back: ${line.label}`,
        amount: formatDecimal(line.amount),
        method: 'disallowed expenditure added to the book profit',
        legalProvision: line.section,
        sourceFactIds: [item.id],
        explanation: 'The books deducted this amount; the Act does not allow it.',
      });
    }
    for (const line of deductions) {
      trace.add({
        lineCode: `${code}.LESS.${line.section}`,
        label: `Allow: ${line.label}`,
        amount: formatDecimal(line.amount.negated()),
        method: 'allowance not deducted in the books',
        legalProvision: line.section,
        sourceFactIds: [item.id],
        explanation: 'The Act allows this amount although the books did not deduct it.',
      });
    }
    if (!bookDepreciation.isZero()) {
      trace.add({
        lineCode: `${code}.BOOK_DEPRECIATION`,
        label: 'Add back depreciation charged in the books',
        amount: formatDecimal(bookDepreciation),
        method: 'book depreciation is replaced by the depreciation of s.32',
        legalProvision: 's.32, s.43(6)',
        sourceFactIds: [item.id],
        explanation: 'Depreciation under the Act is computed on the blocks of assets instead.',
      });
    }
    for (const block of blocks) {
      trace.add({
        lineCode: `${code}.DEP.${block.code}`,
        label: `Depreciation: ${block.label} at ${formatDecimal(block.rate.times(100))}%`,
        amount: formatDecimal(block.depreciation.negated()),
        method: `rate x (opening ${formatDecimal(block.openingWdv)} + additions of 180 days or more ${formatDecimal(block.additionsFull)} - sales ${formatDecimal(block.saleProceeds)}) plus half the rate on additions of fewer than 180 days ${formatDecimal(block.additionsHalf)}`,
        legalProvision: 's.32(1)(ii), Rule 5 and Appendix I',
        sourceFactIds: [item.id],
        explanation: `Closing written-down value ${formatDecimal(block.closingWdv)}.`,
      });
    }
    trace.add({
      lineCode: `${code}.INCOME`,
      label: `Business income${speculative ? ' (speculative)' : ''}${income.isNegative() ? ' - loss' : ''}`,
      amount: formatDecimal(income),
      method:
        'book profit + disallowances - allowances + book depreciation - depreciation under s.32',
      legalProvision: 'ss.28-43D',
      sourceFactIds: [item.id],
      explanation: 'Profits and gains of business or profession on regular books of account.',
    });
  }

  const sum = (predicate: (line: BooksLine) => boolean): Decimal =>
    lines.filter(predicate).reduce((total, line) => total.plus(line.income), ZERO);
  return {
    lines,
    income: sum(() => true),
    speculativeIncome: sum((line) => line.speculative),
    nonSpeculativeIncome: sum((line) => !line.speculative),
    sourceItemIds: lines.map((line) => line.itemId),
  };
}
