import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '@taxsuite/tax-engine';
import { pinCodeNumber, text, type DraftBuilder, type Itr1IdentityInput } from './itr1-ay2026-27';

/**
 * Schedule S (salary) and Schedule OS (other sources) as ITR-2 and ITR-3 share them: the same
 * mapping, written under the form's own base path. Assumptions A-020 and A-037 to A-040.
 */
const NATURE_OF_EMPLOYMENT = new Set(['CGOV', 'SGOV', 'PSU', 'PE', 'PESG', 'PEPS', 'PEO', 'OTH']);
const s = (d: Decimal): string => formatDecimal(d);

export function mapSalarySchedule(
  b: DraftBuilder,
  base: string,
  args: {
    input: TaxCaseInput;
    detail: NonNullable<TaxComputationOutput['selectedRegimeDetail']>;
    salaryIncome: Decimal;
    identity: Itr1IdentityInput | undefined;
  },
): void {
  const { input, detail, salaryIncome } = args;
  const request = { identity: args.identity };
  const salaryItems = input.incomeItems.filter((item) => item.headCode === 'SALARY');
  if (salaryItems.length > 0) {
    const sch = `${base}/ScheduleS`;
    const category = request.identity?.identity?.employerCategory;
    salaryItems.forEach((item, index) => {
      const row = `${sch}/Salaries/${index}`;
      const details = (item.details ?? {}) as Record<string, unknown>;
      b.set(`${row}/NameOfEmployer`, item.sourceName, 'MAPPED_DIRECT', 'salary item');
      if (category && NATURE_OF_EMPLOYMENT.has(category)) {
        b.set(
          `${row}/NatureOfEmployment`,
          category,
          'MAPPED_DIRECT',
          'taxpayer identity employer category',
        );
      } else {
        b.gap(
          `${row}/NatureOfEmployment`,
          'NO_SOURCE',
          'taxpayer identity',
          'Record the employer category',
        );
      }
      const tan = text(details['employerTan']);
      if (tan)
        b.set(`${row}/TANofEmployer`, tan, 'MAPPED_DIRECT', 'salary item details.employerTan');
      const address = (details['employerAddress'] ?? {}) as Record<string, unknown>;
      const addr = text(address['addrDetail']);
      const city = text(address['cityOrTownOrDistrict']);
      const state = text(address['stateCode']);
      if (addr && city && state) {
        b.set(
          `${row}/AddressDetail/AddrDetail`,
          addr,
          'MAPPED_DIRECT',
          'salary item details.employerAddress',
        );
        b.set(
          `${row}/AddressDetail/CityOrTownOrDistrict`,
          city,
          'MAPPED_DIRECT',
          'salary item details.employerAddress',
        );
        b.set(
          `${row}/AddressDetail/StateCode`,
          state,
          'MAPPED_DIRECT',
          'salary item details.employerAddress',
        );
        const pin = pinCodeNumber(text(address['pinCode']));
        if (pin !== undefined)
          b.set(
            `${row}/AddressDetail/PinCode`,
            pin,
            'MAPPED_DIRECT',
            'salary item details.employerAddress',
          );
      } else {
        b.gap(
          `${row}/AddressDetail`,
          'NO_SOURCE',
          'salary item details.employerAddress',
          'Record the employer address, city and state code',
        );
      }
      b.amount(`${row}/Salarys/GrossSalary`, item.grossAmount, 'salary item gross amount');
      b.amount(
        `${row}/Salarys/Salary`,
        item.grossAmount,
        'salary item gross amount (all treated as s.17(1) salary, A-020)',
        true,
      );
      for (const key of [
        'ValueOfPerquisites',
        'ProfitsinLieuOfSalary',
        'IncomeNotified89A',
        'IncomeNotifiedOther89A',
      ]) {
        b.set(`${row}/Salarys/${key}`, 0, 'MAPPED_DERIVED', 'not modelled (A-020)');
      }
    });
    const standard = parseMoney(detail.standardDeduction);
    const professional = parseMoney(detail.professionalTax);
    b.amount(`${sch}/TotalGrossSalary`, detail.salaryGross, 'selectedRegimeDetail.salaryGross');
    b.set(
      `${sch}/AllwncExtentExemptUs10`,
      0,
      'MAPPED_DERIVED',
      'section 10 exemptions are record-only',
    );
    b.amount(`${sch}/NetSalary`, detail.salaryGross, 'selectedRegimeDetail.salaryGross', true);
    b.amount(
      `${sch}/DeductionUS16`,
      s(standard.plus(professional)),
      'standard deduction + professional tax',
      true,
    );
    b.amount(
      `${sch}/DeductionUnderSection16ia`,
      s(standard),
      'selectedRegimeDetail.standardDeduction',
    );
    b.set(`${sch}/EntertainmntalwncUs16ii`, 0, 'MAPPED_DERIVED', 'not modelled');
    b.amount(
      `${sch}/ProfessionalTaxUs16iii`,
      s(professional),
      'selectedRegimeDetail.professionalTax',
    );
    b.amount(`${sch}/TotIncUnderHeadSalaries`, s(salaryIncome), 'incomeByHead.SALARY');
  }
}

export function mapOtherSourcesSchedule(
  b: DraftBuilder,
  base: string,
  args: { input: TaxCaseInput; otherIncome: Decimal; skeleton: unknown },
): void {
  const { input, otherIncome, skeleton } = args;
  b.set(
    `${base}/ScheduleOS`,
    structuredClone(skeleton),
    'MAPPED_DERIVED',
    'schema-required amounts, 0 where the case has no such income',
  );
  const os = `${base}/ScheduleOS`;
  const otherItems = input.incomeItems.filter((item) => item.headCode === 'OTHER_SOURCES');
  // The web form stores savings interest as subhead BANK_INTEREST with the category in details.
  const categoryOf = (item: (typeof otherItems)[number]): string => {
    const declared = item.details?.['sourceCategory'];
    if (typeof declared === 'string' && declared !== '') return declared;
    return item.subheadCode === 'BANK_INTEREST'
      ? 'SAVINGS_ACCOUNT_INTEREST'
      : (item.subheadCode ?? '');
  };
  const sumOf = (codes: string[]): string =>
    s(
      otherItems
        .filter((item) => codes.includes(categoryOf(item)))
        .reduce((total, item) => total.plus(parseMoney(item.grossAmount)), parseMoney('0')),
    );
  const savings = sumOf(['SAVINGS_ACCOUNT_INTEREST']);
  const deposits = sumOf(['FIXED_DEPOSIT_INTEREST']);
  const dividend = sumOf(['DIVIDEND']);
  const known = ['SAVINGS_ACCOUNT_INTEREST', 'FIXED_DEPOSIT_INTEREST', 'DIVIDEND'];
  const unclassified = s(
    otherItems
      .filter((item) => !known.includes(categoryOf(item)))
      .reduce((total, item) => total.plus(parseMoney(item.grossAmount)), parseMoney('0')),
  );
  const interestTotal = s(parseMoney(savings).plus(parseMoney(deposits)));
  const osRow = `${os}/IncOthThanOwnRaceHorse`;
  b.amount(`${osRow}/GrossIncChrgblTaxAtAppRate`, s(otherIncome), 'incomeByHead.OTHER_SOURCES');
  b.amount(`${osRow}/DividendGross`, dividend, 'other-sources items, subhead DIVIDEND');
  b.amount(`${osRow}/DividendOthThan22e`, dividend, 'other-sources items, subhead DIVIDEND');
  b.amount(`${osRow}/InterestGross`, interestTotal, 'savings and deposit interest', true);
  b.amount(
    `${osRow}/IntrstFrmSavingBank`,
    savings,
    'other-sources items, subhead SAVINGS_ACCOUNT_INTEREST',
  );
  b.amount(
    `${osRow}/IntrstFrmTermDeposit`,
    deposits,
    'other-sources items, subhead FIXED_DEPOSIT_INTEREST',
  );
  b.amount(`${osRow}/AnyOtherIncome`, unclassified, 'other-sources items with another subhead');
  if (parseMoney(dividend).greaterThan(parseMoney('0'))) {
    b.gap(
      `${os}/DividendIncUs115BBDA`,
      'NO_SOURCE',
      'other-sources items',
      'Dividend needs its quarterly break-up; the case records only the total',
    );
  }
  if (parseMoney(unclassified).greaterThan(parseMoney('0'))) {
    b.gap(
      `${osRow}/OthersInc`,
      'NO_SOURCE',
      'other-sources items',
      'Other income needs a nature description for each item',
    );
  }
  b.amount(`${os}/TotOthSrcNoRaceHorse`, s(otherIncome), 'incomeByHead.OTHER_SOURCES', true);
  b.amount(`${os}/IncChargeable`, s(otherIncome), 'incomeByHead.OTHER_SOURCES', true);
}
