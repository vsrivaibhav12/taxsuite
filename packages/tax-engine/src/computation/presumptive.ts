import type { IncomeItem, TaxCaseInput, UUID } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import { BOOKS_SCHEME } from './business-books';
import type { IssueCollector } from './blockers';
import type { RuleParameterReader } from './parameters';
import { safeMoney } from './salary';

const ZERO = parseMoney('0');

export type PresumptiveScheme = 'S44AD' | 'S44ADA' | 'S44AE';
const SCHEMES: ReadonlySet<string> = new Set(['S44AD', 'S44ADA', 'S44AE']);

export interface PresumptiveVehicle {
  /** HEAVY: gross vehicle weight above the released threshold. */
  kind: 'HEAVY' | 'OTHER';
  grossWeightKg: Decimal;
  months: number;
  amount: Decimal;
}

export interface PresumptiveLine {
  itemId: UUID;
  scheme: PresumptiveScheme;
  natureOfBusiness: string;
  /** s.44AD: turnover by banking channels or digital modes; s.44ADA: gross receipts by those modes. */
  receiptsDigital: Decimal;
  receiptsOther: Decimal;
  totalReceipts: Decimal;
  /** Deemed profit under the scheme, before any higher declaration. */
  presumptiveIncome: Decimal;
  /** s.44AD only: the part of the deemed profit at the digital-receipts rate, and at the other rate. */
  incomeAtDigitalRate: Decimal;
  incomeAtOtherRate: Decimal;
  /** What the assessee declares (never below the presumptive figure). */
  declaredIncome: Decimal;
  vehicles: PresumptiveVehicle[];
}

export interface PresumptiveComputation {
  lines: PresumptiveLine[];
  /** Business income from all presumptive lines, as declared. */
  income: Decimal;
  sourceItemIds: UUID[];
}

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

/**
 * Presumptive taxation of small business and professions (ss.44AD, 44ADA, 44AE). Every limit
 * and rate is read from the release. The module only computes the deemed profit; it does not
 * decide eligibility beyond the released limits, and a case outside them blocks the run.
 */
export function computePresumptiveIncome(args: {
  input: TaxCaseInput;
  reader: RuleParameterReader;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): PresumptiveComputation {
  const { input, reader, trace, issues } = args;
  const items = input.incomeItems.filter(
    (item) => item.headCode === 'BUSINESS_PROFESSION' && item.details['scheme'] !== BOOKS_SCHEME,
  );
  const lines: PresumptiveLine[] = [];
  if (items.length === 0) return { lines, income: ZERO, sourceItemIds: [] };

  for (const item of items) {
    const scheme = String(item.details['scheme'] ?? '');
    if (!SCHEMES.has(scheme)) {
      issues.blocker(
        'BUSINESS_SCHEME_REQUIRED',
        `business item ${item.id} needs details.scheme of S44AD, S44ADA or S44AE; use BOOKS for regular books of account`,
        `incomeItems[${item.id}].details.scheme`,
      );
      continue;
    }
    const natureOfBusiness = String(item.details['natureOfBusiness'] ?? '').trim();
    if (!natureOfBusiness) {
      issues.blocker(
        'BUSINESS_NATURE_REQUIRED',
        `business item ${item.id} needs details.natureOfBusiness (the business or profession code)`,
        `incomeItems[${item.id}].details.natureOfBusiness`,
      );
    }
    const declaredRaw = item.details['declaredIncome'];

    let receiptsDigital = ZERO;
    let receiptsOther = ZERO;
    let presumptive = ZERO;
    let incomeAtDigitalRate = ZERO;
    let incomeAtOtherRate = ZERO;
    const vehicles: PresumptiveVehicle[] = [];

    if (scheme === 'S44AD' || scheme === 'S44ADA') {
      const key = scheme === 'S44AD' ? '44AD' : '44ADA';
      receiptsDigital = detailMoney(item, 'receiptsDigital', issues);
      receiptsOther = detailMoney(item, 'receiptsOther', issues);
      const total = receiptsDigital.plus(receiptsOther);
      const baseLimit = parseMoney(reader.decimal(`PRESUMPTIVE.${key}.LIMIT`));
      const digitalLimit = parseMoney(reader.decimal(`PRESUMPTIVE.${key}.LIMIT_MOSTLY_DIGITAL`));
      const cashShare = parseMoney(
        reader.decimal(`PRESUMPTIVE.${key}.OTHER_SHARE_FOR_HIGHER_LIMIT`),
      );
      const mostlyDigital =
        total.greaterThan(ZERO) && receiptsOther.dividedBy(total).lessThanOrEqualTo(cashShare);
      const limit = mostlyDigital ? digitalLimit : baseLimit;
      if (total.greaterThan(limit)) {
        issues.blocker(
          'PRESUMPTIVE_LIMIT_EXCEEDED',
          `${scheme} receipts ${formatDecimal(total)} exceed the limit ${formatDecimal(limit)}; the presumptive scheme does not apply`,
          `incomeItems[${item.id}]`,
        );
      }
      if (scheme === 'S44AD') {
        const rateDigital = parseMoney(reader.decimal('PRESUMPTIVE.44AD.RATE_DIGITAL'));
        const rateOther = parseMoney(reader.decimal('PRESUMPTIVE.44AD.RATE_OTHER'));
        incomeAtDigitalRate = receiptsDigital.times(rateDigital);
        incomeAtOtherRate = receiptsOther.times(rateOther);
        presumptive = incomeAtDigitalRate.plus(incomeAtOtherRate);
      } else {
        presumptive = total.times(parseMoney(reader.decimal('PRESUMPTIVE.44ADA.RATE')));
      }
    } else {
      const maxVehicles = parseMoney(reader.decimal('PRESUMPTIVE.44AE.MAX_VEHICLES'));
      const heavyThreshold = parseMoney(reader.decimal('PRESUMPTIVE.44AE.HEAVY_THRESHOLD_KG'));
      const heavyPerTonne = parseMoney(reader.decimal('PRESUMPTIVE.44AE.HEAVY_PER_TONNE_MONTH'));
      const otherPerMonth = parseMoney(reader.decimal('PRESUMPTIVE.44AE.OTHER_PER_MONTH'));
      const rawVehicles = item.details['vehicles'];
      if (!Array.isArray(rawVehicles) || rawVehicles.length === 0) {
        issues.blocker(
          'VEHICLES_REQUIRED',
          `S44AE item ${item.id} needs details.vehicles with weight and months for each goods carriage`,
          `incomeItems[${item.id}].details.vehicles`,
        );
      } else {
        if (parseMoney(String(rawVehicles.length)).greaterThan(maxVehicles)) {
          issues.blocker(
            'PRESUMPTIVE_LIMIT_EXCEEDED',
            `S44AE allows at most ${formatDecimal(maxVehicles)} goods carriages; ${rawVehicles.length} were entered`,
            `incomeItems[${item.id}].details.vehicles`,
          );
        }
        rawVehicles.forEach((raw, index) => {
          const record = (raw ?? {}) as Record<string, unknown>;
          const months = Number(record['months']);
          const weightText =
            typeof record['grossWeightKg'] === 'string' ? record['grossWeightKg'] : '0';
          const weight = safeMoney(
            weightText,
            `incomeItems[${item.id}].details.vehicles[${index}].grossWeightKg`,
            issues,
          );
          if (!Number.isInteger(months) || months < 1 || months > 12) {
            issues.blocker(
              'INVALID_INPUT_AMOUNT',
              `vehicle ${index + 1}: months must be a whole number from 1 to 12 (a part month counts as a full month)`,
              `incomeItems[${item.id}].details.vehicles[${index}].months`,
            );
            return;
          }
          const heavy = weight.greaterThan(heavyThreshold);
          // Per tonne of gross vehicle weight, a part of a tonne counting as a whole tonne.
          const tonnes = weight.dividedBy(1000).ceil();
          const amount = heavy
            ? tonnes.times(heavyPerTonne).times(months)
            : otherPerMonth.times(months);
          vehicles.push({ kind: heavy ? 'HEAVY' : 'OTHER', grossWeightKg: weight, months, amount });
          presumptive = presumptive.plus(amount);
        });
      }
    }

    let declared = presumptive;
    if (declaredRaw !== undefined && declaredRaw !== null && declaredRaw !== '') {
      // Read like every other amount: a non-string blocks instead of silently falling back.
      declared = detailMoney(item, 'declaredIncome', issues);
      if (declared.lessThan(presumptive)) {
        issues.blocker(
          'PRESUMPTIVE_INCOME_BELOW_DEEMED',
          `declared income ${formatDecimal(declared)} is below the presumptive ${formatDecimal(presumptive)}; that needs books of account and an audit (s.44AB), which are not supported`,
          `incomeItems[${item.id}].details.declaredIncome`,
        );
      }
    }

    lines.push({
      itemId: item.id,
      scheme: scheme as PresumptiveScheme,
      natureOfBusiness,
      receiptsDigital,
      receiptsOther,
      totalReceipts: receiptsDigital.plus(receiptsOther),
      presumptiveIncome: presumptive,
      incomeAtDigitalRate,
      incomeAtOtherRate,
      declaredIncome: declared,
      vehicles,
    });
    trace.add({
      lineCode: `PRESUMPTIVE.${scheme}.${item.id}`,
      label: `Presumptive income (${scheme.replace('S', 's.')})`,
      amount: formatDecimal(declared),
      method:
        scheme === 'S44AE'
          ? 'sum over goods carriages of the per-month presumptive amount x months'
          : 'receipts x the released rate(s)',
      legalProvision:
        scheme === 'S44AD'
          ? 'Section 44AD'
          : scheme === 'S44ADA'
            ? 'Section 44ADA'
            : 'Section 44AE',
      ruleParameterCode: `PRESUMPTIVE.${scheme === 'S44AE' ? '44AE.MAX_VEHICLES' : scheme === 'S44AD' ? '44AD.RATE_DIGITAL' : '44ADA.RATE'}`,
      sourceFactIds: [item.id],
      explanation: `Deemed profit ${formatDecimal(presumptive)}; declared ${formatDecimal(declared)}. Expenses and depreciation are deemed allowed.`,
    });
  }

  const income = lines.reduce((total, line) => total.plus(line.declaredIncome), ZERO);
  trace.add({
    lineCode: 'PRESUMPTIVE.TOTAL',
    label: 'Business income (presumptive)',
    amount: formatDecimal(income),
    method: 'sum of presumptive lines',
    legalProvision: 'Sections 44AD, 44ADA, 44AE',
    sourceFactIds: lines.map((line) => line.itemId),
    explanation: `Business income of ${formatDecimal(income)} from ${lines.length} presumptive line(s).`,
  });
  return { lines, income, sourceItemIds: lines.map((line) => line.itemId) };
}
