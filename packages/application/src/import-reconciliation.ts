import type { UUID } from '@taxsuite/domain';
import { clusterAisDuplicates } from './ais-duplicate-clusters';
import { buildReconciliationMatrix } from './reconciliation-matrix';

/**
 * Deterministic comparison of imported taxpayer data (AIS, Form 26AS, prefill)
 * with what the preparer entered and with confirmed Form 16 facts. It is a pure
 * function: it reads no database, computes no tax, applies no tolerance (amounts
 * must agree to the paisa) and changes nothing. Its output is a list of items for
 * a reviewer; an imported value stays a proposal and never replaces an entered one.
 */
export type ImportCategory = 'SALARY' | 'SAVINGS_INTEREST' | 'FD_INTEREST' | 'TDS' | 'PREFILL';

export type ImportMatchStatus =
  'MATCHED' | 'MISMATCHED' | 'MISSING_A' | 'MISSING_B' | 'POSSIBLE_DUPLICATE' | 'NEEDS_REVIEW';

export interface ImportedFact {
  id: UUID;
  documentId: UUID;
  documentType: string;
  factCode: string;
  /** The reviewed value when a reviewer corrected it, otherwise the extracted one. */
  value: unknown;
  reviewState: 'PENDING' | 'ACCEPTED' | 'CORRECTED';
}

export interface EnteredSalary {
  id: UUID;
  sourceName: string | null;
  gross: string;
  exempt: string;
  taxable: string | null;
}

export interface EnteredOtherSource {
  id: UUID;
  subheadCode: string | null;
  sourceCategory: string | null;
  gross: string;
}

export interface EnteredCredit {
  id: UUID;
  creditType: string;
  amount: string;
  payer: string | null;
}

export interface EnteredProfile {
  clientName: string;
  clientKind: string | null;
  residentialStatus: string | null;
  citizenship: string | null;
  identityCategory: string | null;
  assessmentYear: string | null;
}

export interface ImportReconciliationInput {
  imports: readonly ImportedFact[];
  salary: readonly EnteredSalary[];
  otherSources: readonly EnteredOtherSource[];
  credits: readonly EnteredCredit[];
  form16: { salaryTaxable: string | null; tdsDeducted: string | null };
  profile: EnteredProfile;
}

export interface ImportReconciliationItem {
  matchStatus: ImportMatchStatus;
  sourceAReference: string;
  sourceBReference: string;
  amountA: string | null;
  amountB: string | null;
  differenceAmount: string | null;
  explanation: string;
  itemData: ImportItemData;
}

export interface ImportItemData {
  category: ImportCategory;
  subject: string;
  /** Imported facts behind this item; reviewing the item reviews exactly these. */
  factIds: UUID[];
  /** Entered records behind this item; they are never changed by a decision. */
  enteredIds: UUID[];
  /** Set only when one imported fact carries the single amount a correction would replace. */
  correctable: { factId: UUID; field: string } | null;
  [key: string]: unknown;
}

export interface ImportReconciliationResult {
  items: ImportReconciliationItem[];
  summary: Record<string, unknown>;
}

const MONEY = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;

function toPaise(value: unknown): bigint | null {
  if (typeof value !== 'string' || !MONEY.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

function fromPaise(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}

function normalise(text: string | null | undefined): string {
  return (text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** True when a date lies outside the financial year that ends in the assessment year ("AY 2026-27" → 2025-04-01..2026-03-31). */
function outsideFinancialYear(date: string, assessmentYear: string | null): boolean {
  const match = /(\d{4})-\d{2}$/.exec(assessmentYear ?? '');
  if (!match || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const end = Number(match[1]);
  return date < `${end - 1}-04-01` || date > `${end}-03-31`;
}

const byId = <T extends { id: string }>(left: T, right: T): number =>
  left.id < right.id ? -1 : left.id > right.id ? 1 : 0;

function importsOf(
  imports: readonly ImportedFact[],
  source: string,
  recordType: string,
): ImportedFact[] {
  return imports
    .filter((fact) => {
      const value = record(fact.value);
      return value['source'] === source && value['recordType'] === recordType;
    })
    .sort(byId);
}

function sumField(facts: readonly ImportedFact[], field: string): bigint {
  return facts.reduce((total, fact) => total + (toPaise(record(fact.value)[field]) ?? 0n), 0n);
}

interface CompareArgs {
  category: ImportCategory;
  subject: string;
  aLabel: string;
  bLabel: string;
  a: bigint | null;
  b: bigint | null;
  what: string;
  factIds: UUID[];
  enteredIds: UUID[];
  correctable?: { factId: UUID; field: string } | null;
  extra?: Record<string, unknown>;
}

function compare(args: CompareArgs): ImportReconciliationItem {
  const { a, b } = args;
  const status: ImportMatchStatus =
    a === null ? 'MISSING_A' : b === null ? 'MISSING_B' : a === b ? 'MATCHED' : 'MISMATCHED';
  const explanation =
    status === 'MATCHED'
      ? `${args.what}: ${args.aLabel} and ${args.bLabel} agree.`
      : status === 'MISMATCHED'
        ? `${args.what}: ${args.aLabel} is ${fromPaise(a as bigint)} and ${args.bLabel} is ${fromPaise(b as bigint)}.`
        : status === 'MISSING_A'
          ? `${args.what}: ${args.bLabel} reports ${fromPaise(b as bigint)} but nothing is recorded in ${args.aLabel}.`
          : `${args.what}: ${args.aLabel} records ${fromPaise(a as bigint)} but ${args.bLabel} reports nothing.`;
  return {
    matchStatus: status,
    sourceAReference: args.aLabel,
    sourceBReference: args.bLabel,
    amountA: a === null ? null : fromPaise(a),
    amountB: b === null ? null : fromPaise(b),
    differenceAmount: a !== null && b !== null ? fromPaise(a - b) : null,
    explanation,
    itemData: {
      category: args.category,
      subject: args.subject,
      factIds: args.factIds,
      enteredIds: args.enteredIds,
      correctable: args.correctable ?? null,
      ...(args.extra ?? {}),
    },
  };
}

function correctableFor(facts: readonly ImportedFact[], field: string) {
  const [only] = facts;
  return facts.length === 1 && only && toPaise(record(only.value)[field]) !== null
    ? { factId: only.id, field }
    : null;
}

interface TdsEntry {
  factId: UUID;
  documentId: UUID;
  source: 'AIS' | 'FORM_26AS';
  tan: string;
  section: string;
  amount: bigint;
  date: string;
  name: string;
}

export function reconcileImports(input: ImportReconciliationInput): ImportReconciliationResult {
  const items: ImportReconciliationItem[] = [];
  const imports = input.imports;
  const aisPresent = imports.some((fact) => record(fact.value)['source'] === 'AIS');

  // ---- salary: entered vs Form 16 vs AIS ----
  const salaryRows = [...input.salary].sort(byId);
  const enteredSalary =
    salaryRows.length === 0
      ? null
      : salaryRows.reduce((total, row) => {
          const taxable =
            row.taxable !== null
              ? toPaise(row.taxable)
              : (toPaise(row.gross) ?? 0n) - (toPaise(row.exempt) ?? 0n);
          return total + (taxable ?? 0n);
        }, 0n);
  const salaryIds = salaryRows.map((row) => row.id);
  const aisSalary = importsOf(imports, 'AIS', 'SALARY');
  const aisSalaryTotal = aisSalary.length === 0 ? null : sumField(aisSalary, 'reportedAmount');
  const form16Salary = toPaise(input.form16.salaryTaxable);
  const aisSalaryIds = aisSalary.map((fact) => fact.id);
  const aisSalaryCorrectable = correctableFor(aisSalary, 'reportedAmount');
  if (form16Salary !== null && (enteredSalary !== null || aisSalary.length > 0)) {
    items.push(
      compare({
        category: 'SALARY',
        subject: 'Salary: entered vs Form 16',
        aLabel: 'ENTERED.SALARY',
        bLabel: 'FORM_16.SALARY_TAXABLE',
        a: enteredSalary,
        b: form16Salary,
        what: 'Salary',
        factIds: [],
        enteredIds: salaryIds,
      }),
    );
  }
  if (aisSalaryTotal !== null) {
    items.push(
      compare({
        category: 'SALARY',
        subject: 'Salary: entered vs AIS',
        aLabel: 'ENTERED.SALARY',
        bLabel: 'AIS.SALARY',
        a: enteredSalary,
        b: aisSalaryTotal,
        what: 'Salary',
        factIds: aisSalaryIds,
        enteredIds: salaryIds,
        correctable: aisSalaryCorrectable,
      }),
    );
    if (form16Salary !== null) {
      items.push(
        compare({
          category: 'SALARY',
          subject: 'Salary: Form 16 vs AIS',
          aLabel: 'FORM_16.SALARY_TAXABLE',
          bLabel: 'AIS.SALARY',
          a: form16Salary,
          b: aisSalaryTotal,
          what: 'Salary',
          factIds: aisSalaryIds,
          enteredIds: [],
          correctable: aisSalaryCorrectable,
        }),
      );
    }
  }

  // ---- savings and fixed-deposit interest vs AIS ----
  const interest = (
    category: 'SAVINGS_INTEREST' | 'FD_INTEREST',
    entered: (row: EnteredOtherSource) => boolean,
    subject: string,
    label: string,
  ) => {
    const rows = input.otherSources.filter(entered).sort(byId);
    const facts = importsOf(imports, 'AIS', category);
    // Entered interest is only questioned when AIS was actually imported.
    if (facts.length === 0 && (rows.length === 0 || !aisPresent)) return;
    items.push(
      compare({
        category,
        subject,
        aLabel: `ENTERED.${category}`,
        bLabel: `AIS.${category}`,
        a: rows.length === 0 ? null : rows.reduce((t, r) => t + (toPaise(r.gross) ?? 0n), 0n),
        b: facts.length === 0 ? null : sumField(facts, 'reportedAmount'),
        what: label,
        factIds: facts.map((fact) => fact.id),
        enteredIds: rows.map((row) => row.id),
        correctable: correctableFor(facts, 'reportedAmount'),
      }),
    );
  };
  interest(
    'SAVINGS_INTEREST',
    (row) =>
      row.sourceCategory === 'SAVINGS_ACCOUNT_INTEREST' || row.subheadCode === 'BANK_INTEREST',
    'Savings account interest: entered vs AIS',
    'Savings account interest',
  );
  interest(
    'FD_INTEREST',
    (row) =>
      row.sourceCategory === 'FIXED_DEPOSIT_INTEREST' ||
      row.subheadCode === 'FIXED_DEPOSIT_INTEREST',
    'Fixed deposit interest: entered vs AIS',
    'Fixed deposit interest',
  );

  // ---- TDS: entered vs Form 16, AIS and Form 26AS, each credit counted once ----
  const entries: TdsEntry[] = [];
  for (const [source, recordType] of [
    ['AIS', 'TDS'],
    ['FORM_26AS', 'TDS'],
  ] as const) {
    for (const fact of importsOf(imports, source, recordType)) {
      const value = record(fact.value);
      const amount = toPaise(value['taxDeducted']);
      if (amount === null) continue;
      entries.push({
        factId: fact.id,
        documentId: fact.documentId,
        source,
        tan: String(value['partyTan'] ?? ''),
        section: String(value['section'] ?? ''),
        amount,
        date: String(value['transactionDate'] ?? ''),
        name: String(value['partyName'] ?? ''),
      });
    }
  }
  const form26asPresent = imports.some((fact) => record(fact.value)['source'] === 'FORM_26AS');
  const clusters = new Map<string, TdsEntry[]>();
  for (const entry of entries) {
    const key = [entry.tan, entry.section, entry.amount.toString(), entry.date].join('|');
    clusters.set(key, [...(clusters.get(key) ?? []), entry]);
  }
  const enteredTds = input.credits.filter((credit) => credit.creditType === 'TDS').sort(byId);
  const taken = new Set<UUID>();
  let rawSum = 0n;
  let onceSum = 0n;

  for (const key of [...clusters.keys()].sort()) {
    const group = clusters.get(key) as TdsEntry[];
    const first = group[0] as TdsEntry;
    const sources = new Set(group.map((entry) => entry.source));
    rawSum += group.reduce((total, entry) => total + entry.amount, 0n);
    onceSum += first.amount;
    const factIds = group.map((entry) => entry.factId);

    // Identity is deductor name AND amount. Entered credits carry no TAN, so a
    // credit with the same amount but a different or missing payer is only a
    // candidate: it is never paired automatically.
    const wanted = normalise(first.name);
    const pick =
      wanted === ''
        ? undefined
        : enteredTds.find(
            (credit) =>
              !taken.has(credit.id) &&
              toPaise(credit.amount) === first.amount &&
              normalise(credit.payer) === wanted,
          );
    if (pick) taken.add(pick.id);
    const candidate = pick
      ? undefined
      : enteredTds.find(
          (credit) => !taken.has(credit.id) && toPaise(credit.amount) === first.amount,
        );
    if (candidate) taken.add(candidate.id);
    const outOfPeriod = outsideFinancialYear(first.date, input.profile.assessmentYear);

    const gap =
      aisPresent && form26asPresent && sources.size === 1
        ? `reported only in ${[...sources][0] === 'AIS' ? 'AIS' : 'Form 26AS'}, not in ${[...sources][0] === 'AIS' ? 'Form 26AS' : 'AIS'}`
        : null;
    const subject = `TDS ${first.section} ${first.name} (${first.tan}) ${fromPaise(first.amount)}${first.date ? ` on ${first.date}` : ''}`;
    const base = {
      category: 'TDS' as const,
      subject,
      aLabel: 'ENTERED.TDS',
      bLabel: [...sources].sort().join('+'),
      a: pick ? (toPaise(pick.amount) as bigint) : null,
      b: first.amount,
      what: 'TDS credit',
      factIds,
      enteredIds: pick ? [pick.id] : [],
      correctable: group.length === 1 ? { factId: first.factId, field: 'taxDeducted' } : null,
      extra: { tan: first.tan, section: first.section, sources: [...sources].sort() },
    };
    const built = compare(base);
    if (candidate) {
      built.matchStatus = 'NEEDS_REVIEW';
      built.explanation = `An entered credit of ${fromPaise(first.amount)} (${candidate.payer ?? 'no payer'}) has the same amount but the deductor identity is not established, so it was not matched automatically.`;
      built.itemData['candidateEnteredIds'] = [candidate.id];
    } else if (pick && outOfPeriod) {
      built.matchStatus = 'NEEDS_REVIEW';
      built.explanation = `TDS credit agrees with the entered credit but its date ${first.date} is outside the financial year of the case.`;
    } else if (!pick && outOfPeriod) {
      built.explanation += ` Its date ${first.date} is outside the financial year of the case.`;
    } else if (pick && gap) {
      built.matchStatus = 'NEEDS_REVIEW';
      built.explanation = `TDS credit agrees with the entered credit but is ${gap}.`;
    } else if (!pick && gap) {
      built.explanation += ` It is also ${gap}.`;
    }
    items.push(built);

    const duplicated = [...sources].filter(
      (source) => group.filter((entry) => entry.source === source).length > 1,
    );
    if (duplicated.length > 0) {
      items.push({
        matchStatus: 'POSSIBLE_DUPLICATE',
        sourceAReference: duplicated.sort().join('+'),
        sourceBReference: duplicated.sort().join('+'),
        amountA: fromPaise(first.amount),
        amountB: fromPaise(first.amount),
        differenceAmount: null,
        explanation: `${group.length} imported entries are identical (same deductor, section, amount and date); the credit is counted once.`,
        itemData: {
          category: 'TDS',
          subject: `Possible duplicate: ${subject}`,
          factIds,
          enteredIds: [],
          correctable: null,
          countedOnce: true,
          entries: group.length,
        },
      });
    }
  }

  if (aisPresent || form26asPresent) {
    for (const credit of enteredTds.filter((candidate) => !taken.has(candidate.id))) {
      items.push(
        compare({
          category: 'TDS',
          subject: `TDS entered ${credit.payer ?? 'without a payer'} ${credit.amount}`,
          aLabel: 'ENTERED.TDS',
          bLabel: [aisPresent ? 'AIS' : null, form26asPresent ? 'FORM_26AS' : null]
            .filter(Boolean)
            .join('+'),
          a: toPaise(credit.amount),
          b: null,
          what: 'Entered TDS credit',
          factIds: [],
          enteredIds: [credit.id],
        }),
      );
    }
  }

  const form16Tds = toPaise(input.form16.tdsDeducted);
  if (form16Tds !== null && enteredTds.length > 0) {
    items.push(
      compare({
        category: 'TDS',
        subject: 'TDS total: entered vs Form 16',
        aLabel: 'ENTERED.TDS',
        bLabel: 'FORM_16.TDS_DEDUCTED',
        a: enteredTds.reduce((total, credit) => total + (toPaise(credit.amount) ?? 0n), 0n),
        b: form16Tds,
        what: 'TDS total',
        factIds: [],
        enteredIds: enteredTds.map((credit) => credit.id),
      }),
    );
  }
  const salaryClusters = [...clusters.values()].filter((group) =>
    (group[0] as TdsEntry).section.startsWith('192'),
  );
  if (form16Tds !== null && salaryClusters.length > 0) {
    items.push(
      compare({
        category: 'TDS',
        subject: 'Salary TDS: Form 16 vs imported (each credit once)',
        aLabel: 'FORM_16.TDS_DEDUCTED',
        bLabel: 'IMPORTED.TDS_192',
        a: form16Tds,
        b: salaryClusters.reduce((total, group) => total + (group[0] as TdsEntry).amount, 0n),
        what: 'Salary TDS',
        factIds: salaryClusters.flatMap((group) => group.map((entry) => entry.factId)),
        enteredIds: [],
      }),
    );
  }

  // ---- AIS interest reported twice (194A TDS line + SFT line, or repeated SFT lines) ----
  // A cluster is a proposal to count the interest once. Merging it (ACCEPT) confirms the first SFT
  // fact and rejects its repeats; the 194A TDS facts are never touched, so the credit survives.
  for (const cluster of clusterAisDuplicates(imports)) {
    const rows = input.otherSources
      .filter((row) =>
        cluster.category === 'SAVINGS_INTEREST'
          ? row.sourceCategory === 'SAVINGS_ACCOUNT_INTEREST' || row.subheadCode === 'BANK_INTEREST'
          : row.sourceCategory === 'FIXED_DEPOSIT_INTEREST' ||
            row.subheadCode === 'FIXED_DEPOSIT_INTEREST',
      )
      .sort(byId);
    const entered =
      rows.length === 0 ? null : rows.reduce((t, r) => t + (toPaise(r.gross) ?? 0n), 0n);
    const counted = toPaise(cluster.amount) as bigint;
    const joint = cluster.kind === 'JOINT_HOLDER_SFT';
    items.push({
      matchStatus: 'POSSIBLE_DUPLICATE',
      sourceAReference: `ENTERED.${cluster.category}`,
      sourceBReference: joint ? 'AIS.SFT (repeated)' : 'AIS.194A+AIS.SFT',
      amountA: entered === null ? null : fromPaise(entered),
      amountB: fromPaise(counted),
      differenceAmount: entered === null ? null : fromPaise(entered - counted),
      explanation: joint
        ? `${cluster.payerName}: ${cluster.sftFactIds.length} AIS interest lines of ${cluster.amount} look like one account reported more than once (possible joint holders). Counted once the interest is ${cluster.amount}; the client's share of a joint account is for the preparer to decide.`
        : `${cluster.payerName}: the section 194A TDS line and the SFT interest line both report ${cluster.amount}. Counted once the interest is ${cluster.amount}.`,
      itemData: {
        category: cluster.category,
        subject: `AIS duplicate: ${cluster.payerName} ${cluster.amount}`,
        factIds: cluster.sftFactIds,
        enteredIds: rows.map((row) => row.id),
        correctable: null,
        countedOnce: true,
        cluster,
      },
    });
  }

  // ---- taxpayer prefill vs client and case ----
  const prefillFacts = imports
    .filter(
      (fact) => fact.documentType === 'TAXPAYER_PREFILL' && fact.factCode.startsWith('PREFILL.'),
    )
    .sort(byId);
  const prefillFields: Array<[string, string, string | null, (a: string, b: string) => boolean]> = [
    ['PREFILL.NAME', 'Name', input.profile.clientName, (a, b) => normalise(a) === normalise(b)],
    [
      'PREFILL.RESIDENTIAL_STATUS',
      'Residential status',
      input.profile.residentialStatus,
      (a, b) => a === b,
    ],
    [
      'PREFILL.CITIZENSHIP',
      'Citizenship',
      input.profile.citizenship,
      (a, b) => normalise(a) === normalise(b),
    ],
    [
      'PREFILL.IDENTITY_CATEGORY',
      'Identity category',
      input.profile.identityCategory ?? input.profile.clientKind,
      (a, b) => a === b,
    ],
    [
      'PREFILL.ASSESSMENT_YEAR',
      'Assessment year',
      input.profile.assessmentYear,
      (a, b) => normalise(a).replace(/^ay /, '') === normalise(b).replace(/^ay /, ''),
    ],
  ];
  for (const fact of prefillFacts) {
    const field = prefillFields.find(([code]) => code === fact.factCode);
    if (!field || typeof fact.value !== 'string') continue;
    const [, label, entered, same] = field;
    const status: ImportMatchStatus =
      entered === null || entered === ''
        ? 'MISSING_A'
        : same(entered, fact.value)
          ? 'MATCHED'
          : 'MISMATCHED';
    items.push({
      matchStatus: status,
      sourceAReference: `ENTERED.${fact.factCode.replace('PREFILL.', '')}`,
      sourceBReference: fact.factCode,
      amountA: null,
      amountB: null,
      differenceAmount: null,
      explanation:
        status === 'MATCHED'
          ? `${label}: the prefill value agrees with the client and case record.`
          : status === 'MISMATCHED'
            ? `${label}: the client and case record says "${entered}" but the prefill says "${fact.value}".`
            : `${label}: the prefill says "${fact.value}" but nothing is recorded for the client and case.`,
      itemData: {
        category: 'PREFILL',
        subject: `${label}: prefill vs client and case`,
        factIds: [fact.id],
        enteredIds: [],
        correctable: null,
        entered: entered ?? null,
        imported: fact.value,
      },
    });
  }

  // Each item names the documents behind its imported facts, so a value posted to a schedule can
  // be linked to its source.
  const documentOf = new Map(imports.map((fact) => [fact.id, fact.documentId]));
  for (const entry of items) {
    entry.itemData.documentIds = [
      ...new Set(
        entry.itemData.factIds
          .map((factId) => documentOf.get(factId))
          .filter((id): id is UUID => id !== undefined),
      ),
    ].sort();
  }

  const open = items.filter((entry) => entry.matchStatus !== 'MATCHED').length;
  const categories = ['SALARY', 'SAVINGS_INTEREST', 'FD_INTEREST', 'TDS', 'PREFILL'] as const;
  return {
    items,
    summary: {
      itemCount: items.length,
      matched: items.length - open,
      mismatches: open,
      importedFactCount: imports.length,
      sources: {
        AIS: aisPresent,
        FORM_26AS: form26asPresent,
        TAXPAYER_PREFILL: prefillFacts.length > 0,
      },
      byCategory: Object.fromEntries(
        categories.map((category) => {
          const inCategory = items.filter((entry) => entry.itemData.category === category);
          return [
            category,
            {
              items: inCategory.length,
              open: inCategory.filter((entry) => entry.matchStatus !== 'MATCHED').length,
            },
          ];
        }),
      ),
      matrix: buildReconciliationMatrix(input),
      tds: {
        entriesImported: entries.length,
        importedSumBeforeOverlap: fromPaise(rawSum),
        importedSumCountedOnce: fromPaise(onceSum),
        overlapRemoved: fromPaise(rawSum - onceSum),
      },
    },
  };
}
