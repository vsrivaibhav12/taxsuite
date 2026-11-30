import {
  type DeductionClaimRecord,
  type DeductionInsert,
  type DeductionUpdate,
  type IncomeItemInsert,
  type IncomeItemRecord,
  type IncomeItemUpdate,
  type InputSnapshotRecord,
  type InputSnapshotSummary,
  type ReconciliationItemRecord,
  type ReconciliationRecord,
  type ReconciliationSummaryRecord,
  type ResolutionCode,
  type TaxCreditInsert,
  type TaxCreditRecord,
  type TaxCreditUpdate,
  type TaxElectionInsert,
  type BookStatementsSource,
  type CapitalTransactionSnapshotRecord,
  type LossBalanceRecord,
  type TaxElectionRecord,
  type TaxElectionUpdate,
  type TaxInputRepository,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import { ServiceError } from '@taxsuite/application';
import type { Pool } from 'pg';
import { withTenant } from './tenant';

interface IncomeRow {
  id: string;
  tax_case_id: string;
  head_code: string;
  subhead_code: string | null;
  source_name: string | null;
  gross_amount: string;
  exempt_amount: string;
  taxable_amount: string | null;
  currency_code: string;
  original_currency_code: string;
  original_gross_amount: string | null;
  exchange_rate_to_inr: string | null;
  exchange_rate_date: string | null;
  exchange_rate_source: string | null;
  conversion_rule_reference: string | null;
  description: string | null;
  source_document_id: string | null;
  source_reference: string | null;
  details_json: Record<string, unknown>;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface DeductionRow {
  id: string;
  tax_case_id: string;
  provision_code: string;
  claimed_amount: string;
  eligible_amount: string | null;
  approved_amount: string | null;
  evidence_status: string;
  source_document_id: string | null;
  source_reference: string | null;
  reviewer_note: string | null;
  details_json: Record<string, unknown>;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface CreditRow {
  id: string;
  tax_case_id: string;
  credit_type: TaxCreditRecord['creditType'];
  deductor_or_bank: string | null;
  identifier_fingerprint: string | null;
  amount_claimed: string;
  amount_matched: string | null;
  challan_or_reference: string | null;
  payment_date: string | null;
  source_document_id: string | null;
  source_reference: string | null;
  details_json: Record<string, unknown>;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface ElectionRow {
  id: string;
  tax_case_id: string;
  client_id: string;
  tax_period_id: string;
  election_code: string;
  selected_value: unknown;
  effective_from: string | null;
  effective_to: string | null;
  evidence_document_id: string | null;
  source_reference: string | null;
  confirmed_by: string | null;
  confirmed_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const INCOME_COLUMNS = `
  id, tax_case_id, head_code, subhead_code, source_name, gross_amount, exempt_amount,
  taxable_amount, currency_code, original_currency_code, original_gross_amount,
  exchange_rate_to_inr, exchange_rate_date::text AS exchange_rate_date,
  exchange_rate_source, conversion_rule_reference, description, source_document_id,
  source_reference, details_json, version, created_at, updated_at
`;

const DEDUCTION_COLUMNS = `
  id, tax_case_id, provision_code, claimed_amount, eligible_amount, approved_amount,
  evidence_status, source_document_id, source_reference, reviewer_note, details_json,
  version, created_at, updated_at
`;

const CREDIT_COLUMNS = `
  id, tax_case_id, credit_type, deductor_or_bank, identifier_fingerprint, amount_claimed,
  amount_matched, challan_or_reference, payment_date::text AS payment_date,
  source_document_id, source_reference, details_json, version, created_at, updated_at
`;

const ELECTION_COLUMNS = `
  e.id, c.id AS tax_case_id, e.client_id, e.tax_period_id, e.election_code,
  e.selected_value, e.effective_from::text AS effective_from,
  e.effective_to::text AS effective_to, e.evidence_document_id, e.source_reference,
  e.confirmed_by, e.confirmed_at, e.version, e.created_at, e.updated_at
`;

const ELECTION_FROM = `
  FROM tax_elections e
  JOIN tax_cases c ON c.client_id = e.client_id AND c.tax_period_id = e.tax_period_id
`;

function mapIncome(row: IncomeRow): IncomeItemRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    headCode: row.head_code,
    subheadCode: row.subhead_code,
    sourceName: row.source_name,
    grossAmount: row.gross_amount,
    exemptAmount: row.exempt_amount,
    taxableAmount: row.taxable_amount,
    currencyCode: 'INR',
    foreignCurrency:
      row.original_currency_code === 'INR' || row.original_gross_amount === null
        ? null
        : {
            originalCurrencyCode: row.original_currency_code,
            originalGrossAmount: row.original_gross_amount,
            exchangeRateToInr: row.exchange_rate_to_inr ?? '',
            exchangeRateDate: row.exchange_rate_date ?? '',
            exchangeRateSource: row.exchange_rate_source ?? '',
            conversionRuleReference: row.conversion_rule_reference ?? '',
          },
    description: row.description,
    sourceDocumentId: row.source_document_id,
    sourceReference: row.source_reference,
    details: row.details_json ?? {},
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapDeduction(row: DeductionRow): DeductionClaimRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    provisionCode: row.provision_code,
    claimedAmount: row.claimed_amount,
    eligibleAmount: row.eligible_amount,
    approvedAmount: row.approved_amount,
    evidenceStatus: row.evidence_status,
    sourceDocumentId: row.source_document_id,
    sourceReference: row.source_reference,
    reviewerNote: row.reviewer_note,
    details: row.details_json ?? {},
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapCredit(row: CreditRow): TaxCreditRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    creditType: row.credit_type,
    deductorOrBank: row.deductor_or_bank,
    identifierFingerprint: row.identifier_fingerprint,
    amountClaimed: row.amount_claimed,
    amountMatched: row.amount_matched,
    challanOrReference: row.challan_or_reference,
    paymentDate: row.payment_date,
    sourceDocumentId: row.source_document_id,
    sourceReference: row.source_reference,
    details: row.details_json ?? {},
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapElection(row: ElectionRow): TaxElectionRecord {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    clientId: row.client_id,
    taxPeriodId: row.tax_period_id,
    electionCode: row.election_code,
    selectedValue: row.selected_value,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    evidenceDocumentId: row.evidence_document_id,
    sourceReference: row.source_reference,
    confirmedBy: row.confirmed_by,
    confirmedAt: row.confirmed_at?.toISOString() ?? null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function foreignCurrencyColumns(value: IncomeItemRecord['foreignCurrency']): unknown[] {
  if (!value) return ['INR', null, null, null, null, null];
  return [
    value['originalCurrencyCode'],
    value['originalGrossAmount'],
    value['exchangeRateToInr'],
    value['exchangeRateDate'],
    value['exchangeRateSource'],
    value['conversionRuleReference'],
  ];
}

function patchValue(patch: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(patch, key) ? patch[key] : undefined;
}

export class PgTaxInputRepository implements TaxInputRepository {
  constructor(private readonly pool: Pool) {}

  async listIncomeItems(firmId: UUID, caseId: UUID): Promise<IncomeItemRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<IncomeRow>(
        `SELECT ${INCOME_COLUMNS} FROM income_items
          WHERE tax_case_id = $1 ORDER BY created_at, id`,
        [caseId],
      );
      return rows.map(mapIncome);
    });
  }

  async findIncomeItem(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
  ): Promise<IncomeItemRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<IncomeRow>(
        `SELECT ${INCOME_COLUMNS} FROM income_items WHERE tax_case_id = $1 AND id = $2`,
        [caseId, itemId],
      );
      return rows[0] ? mapIncome(rows[0]) : null;
    });
  }

  async insertIncomeItem(input: IncomeItemInsert): Promise<IncomeItemRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const foreign = foreignCurrencyColumns(input.foreignCurrency);
      const { rows } = await client.query<IncomeRow>(
        `INSERT INTO income_items (
           tax_case_id, head_code, subhead_code, source_name, gross_amount,
           exempt_amount, taxable_amount, original_currency_code, original_gross_amount,
           exchange_rate_to_inr, exchange_rate_date, exchange_rate_source,
           conversion_rule_reference, description, source_document_id, source_reference,
           details_json, version, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$19)
         RETURNING ${INCOME_COLUMNS}`,
        [
          input.caseId,
          input.headCode,
          input.subheadCode,
          input.sourceName,
          input.grossAmount,
          input.exemptAmount,
          input.taxableAmount,
          ...foreign,
          input.description,
          input.sourceDocumentId,
          input.sourceReference,
          JSON.stringify(input.details),
          input.version,
          input.actorId,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Income item insert returned no row');
      return mapIncome(row);
    });
  }

  async updateIncomeItem(input: IncomeItemUpdate): Promise<IncomeItemRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const assignments: string[] = [];
      const values: unknown[] = [input.caseId, input.itemId, input.expectedVersion];
      const add = (column: string, value: unknown, cast = ''): void => {
        values.push(value);
        assignments.push(`${column} = $${values.length}${cast}`);
      };
      const patch = input.patch;
      const simple: Array<[string, string]> = [
        ['subheadCode', 'subhead_code'],
        ['sourceName', 'source_name'],
        ['grossAmount', 'gross_amount'],
        ['exemptAmount', 'exempt_amount'],
        ['taxableAmount', 'taxable_amount'],
        ['description', 'description'],
        ['sourceDocumentId', 'source_document_id'],
        ['sourceReference', 'source_reference'],
      ];
      for (const [key, column] of simple) {
        const value = patchValue(patch, key);
        if (value !== undefined) add(column, value);
      }
      const details = patchValue(patch, 'details');
      if (details !== undefined) add('details_json', JSON.stringify(details), '::jsonb');
      const foreign = patchValue(patch, 'foreignCurrency');
      if (foreign !== undefined) {
        const columns = foreignCurrencyColumns(foreign as IncomeItemRecord['foreignCurrency']);
        add('original_currency_code', columns[0]);
        add('original_gross_amount', columns[1]);
        add('exchange_rate_to_inr', columns[2]);
        add('exchange_rate_date', columns[3]);
        add('exchange_rate_source', columns[4]);
        add('conversion_rule_reference', columns[5]);
      }
      values.push(input.actorId);
      const actorParam = `$${values.length}`;
      assignments.push(`updated_by = ${actorParam}`, 'updated_at = now()', 'version = version + 1');
      const { rows } = await client.query<IncomeRow>(
        `UPDATE income_items SET ${assignments.join(', ')}
          WHERE tax_case_id = $1 AND id = $2 AND version = $3
          RETURNING ${INCOME_COLUMNS}`,
        values,
      );
      return rows[0] ? mapIncome(rows[0]) : null;
    });
  }

  async deleteIncomeItem(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        `DELETE FROM income_items WHERE tax_case_id = $1 AND id = $2 AND version = $3`,
        [caseId, itemId, expectedVersion],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async listDeductionClaims(firmId: UUID, caseId: UUID): Promise<DeductionClaimRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<DeductionRow>(
        `SELECT ${DEDUCTION_COLUMNS} FROM deduction_claims
          WHERE tax_case_id = $1 ORDER BY created_at, id`,
        [caseId],
      );
      return rows.map(mapDeduction);
    });
  }

  async findDeductionClaim(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
  ): Promise<DeductionClaimRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<DeductionRow>(
        `SELECT ${DEDUCTION_COLUMNS} FROM deduction_claims WHERE tax_case_id = $1 AND id = $2`,
        [caseId, itemId],
      );
      return rows[0] ? mapDeduction(rows[0]) : null;
    });
  }

  async insertDeductionClaim(input: DeductionInsert): Promise<DeductionClaimRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<DeductionRow>(
        `INSERT INTO deduction_claims (
           tax_case_id, provision_code, claimed_amount, eligible_amount, approved_amount,
           evidence_status, source_document_id, source_reference, reviewer_note,
           details_json, version, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$12)
         RETURNING ${DEDUCTION_COLUMNS}`,
        [
          input.caseId,
          input.provisionCode,
          input.claimedAmount,
          input.eligibleAmount,
          input.approvedAmount,
          input.evidenceStatus,
          input.sourceDocumentId,
          input.sourceReference,
          input.reviewerNote,
          JSON.stringify(input.details),
          input.version,
          input.actorId,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Deduction claim insert returned no row');
      return mapDeduction(row);
    });
  }

  async updateDeductionClaim(input: DeductionUpdate): Promise<DeductionClaimRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const assignments: string[] = [];
      const values: unknown[] = [input.caseId, input.itemId, input.expectedVersion];
      const add = (column: string, value: unknown, cast = ''): void => {
        values.push(value);
        assignments.push(`${column} = $${values.length}${cast}`);
      };
      const simple: Array<[string, string]> = [
        ['claimedAmount', 'claimed_amount'],
        ['eligibleAmount', 'eligible_amount'],
        ['approvedAmount', 'approved_amount'],
        ['evidenceStatus', 'evidence_status'],
        ['sourceDocumentId', 'source_document_id'],
        ['sourceReference', 'source_reference'],
        ['reviewerNote', 'reviewer_note'],
      ];
      for (const [key, column] of simple) {
        const value = patchValue(input.patch, key);
        if (value !== undefined) add(column, value);
      }
      const details = patchValue(input.patch, 'details');
      if (details !== undefined) add('details_json', JSON.stringify(details), '::jsonb');
      values.push(input.actorId);
      assignments.push(`updated_by = $${values.length}`, 'updated_at = now()', 'version = version + 1');
      const { rows } = await client.query<DeductionRow>(
        `UPDATE deduction_claims SET ${assignments.join(', ')}
          WHERE tax_case_id = $1 AND id = $2 AND version = $3
          RETURNING ${DEDUCTION_COLUMNS}`,
        values,
      );
      return rows[0] ? mapDeduction(rows[0]) : null;
    });
  }

  async deleteDeductionClaim(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        `DELETE FROM deduction_claims WHERE tax_case_id = $1 AND id = $2 AND version = $3`,
        [caseId, itemId, expectedVersion],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async listTaxCredits(firmId: UUID, caseId: UUID): Promise<TaxCreditRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<CreditRow>(
        `SELECT ${CREDIT_COLUMNS} FROM tax_credits
          WHERE tax_case_id = $1 ORDER BY created_at, id`,
        [caseId],
      );
      return rows.map(mapCredit);
    });
  }

  async findTaxCredit(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
  ): Promise<TaxCreditRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<CreditRow>(
        `SELECT ${CREDIT_COLUMNS} FROM tax_credits WHERE tax_case_id = $1 AND id = $2`,
        [caseId, itemId],
      );
      return rows[0] ? mapCredit(rows[0]) : null;
    });
  }

  async insertTaxCredit(input: TaxCreditInsert): Promise<TaxCreditRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<CreditRow>(
        `INSERT INTO tax_credits (
           tax_case_id, credit_type, deductor_or_bank, identifier_fingerprint,
           amount_claimed, amount_matched, challan_or_reference, payment_date,
           source_document_id, source_reference, details_json, version,
           created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$13)
         RETURNING ${CREDIT_COLUMNS}`,
        [
          input.caseId,
          input.creditType,
          input.deductorOrBank,
          input.identifierFingerprint,
          input.amountClaimed,
          input.amountMatched,
          input.challanOrReference,
          input.paymentDate,
          input.sourceDocumentId,
          input.sourceReference,
          JSON.stringify(input.details),
          input.version,
          input.actorId,
        ],
      );
      const row = rows[0];
      if (!row) throw new Error('Tax credit insert returned no row');
      return mapCredit(row);
    });
  }

  async updateTaxCredit(input: TaxCreditUpdate): Promise<TaxCreditRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const assignments: string[] = [];
      const values: unknown[] = [input.caseId, input.itemId, input.expectedVersion];
      const add = (column: string, value: unknown, cast = ''): void => {
        values.push(value);
        assignments.push(`${column} = $${values.length}${cast}`);
      };
      const simple: Array<[string, string]> = [
        ['amountClaimed', 'amount_claimed'],
        ['amountMatched', 'amount_matched'],
        ['challanOrReference', 'challan_or_reference'],
        ['paymentDate', 'payment_date'],
        ['deductorOrBank', 'deductor_or_bank'],
        ['sourceDocumentId', 'source_document_id'],
        ['sourceReference', 'source_reference'],
      ];
      for (const [key, column] of simple) {
        const value = patchValue(input.patch, key);
        if (value !== undefined) add(column, value);
      }
      const details = patchValue(input.patch, 'details');
      if (details !== undefined) add('details_json', JSON.stringify(details), '::jsonb');
      values.push(input.actorId);
      assignments.push(`updated_by = $${values.length}`, 'updated_at = now()', 'version = version + 1');
      const { rows } = await client.query<CreditRow>(
        `UPDATE tax_credits SET ${assignments.join(', ')}
          WHERE tax_case_id = $1 AND id = $2 AND version = $3
          RETURNING ${CREDIT_COLUMNS}`,
        values,
      );
      return rows[0] ? mapCredit(rows[0]) : null;
    });
  }

  async deleteTaxCredit(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        `DELETE FROM tax_credits WHERE tax_case_id = $1 AND id = $2 AND version = $3`,
        [caseId, itemId, expectedVersion],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async listTaxElections(firmId: UUID, caseId: UUID): Promise<TaxElectionRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ElectionRow>(
        `SELECT ${ELECTION_COLUMNS} ${ELECTION_FROM}
          WHERE c.firm_id = $1 AND c.id = $2 ORDER BY e.created_at, e.id`,
        [firmId, caseId],
      );
      return rows.map(mapElection);
    });
  }

  async listLossBalances(firmId: UUID, caseId: UUID): Promise<LossBalanceRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        loss_head_code: string;
        loss_type_code: string;
        origin_period_code: string | null;
        prior_filing_date: string | null;
        opening_amount: string;
        utilised_amount: string;
        closing_amount: string;
        verified_status: 'UNVERIFIED' | 'VERIFIED' | 'DISPUTED';
      }>(
        `SELECT l.id, l.loss_head_code, l.loss_type_code,
                l.details_json->>'originPeriodCode' AS origin_period_code,
                l.details_json->>'priorReturnFilingDate' AS prior_filing_date,
                l.opening_amount::text AS opening_amount,
                l.utilised_amount::text AS utilised_amount,
                l.closing_amount::text AS closing_amount,
                l.verified_status
           FROM loss_balances l
           JOIN tax_cases c ON c.client_id = l.client_id AND c.tax_period_id = l.tax_period_id
          WHERE c.firm_id = $1 AND c.id = $2
          ORDER BY l.created_at, l.id`,
        [firmId, caseId],
      );
      return rows.map((row) => ({
        id: row.id,
        lossHeadCode: row.loss_head_code,
        lossTypeCode: row.loss_type_code,
        originPeriodCode: row.origin_period_code ?? '',
        openingAmount: row.opening_amount,
        utilisedAmount: row.utilised_amount,
        closingAmount: row.closing_amount,
        verifiedStatus: row.verified_status,
        ...(row.prior_filing_date && /^\d{4}-\d{2}-\d{2}$/.test(row.prior_filing_date)
          ? { priorReturnFilingDate: row.prior_filing_date }
          : {}),
      }));
    });
  }

  async listBookStatementsForSnapshot(firmId: UUID, caseId: UUID): Promise<BookStatementsSource[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const imports = await client.query<{
        id: string;
        snapshot_sha256: string;
        company_name: string;
        period_start: string;
        period_end: string;
      }>(
        `SELECT i.id, i.snapshot_sha256, i.company_name,
                i.period_start::text AS period_start, i.period_end::text AS period_end
           FROM accounting_imports i
           JOIN tax_cases c ON c.id = i.tax_case_id
          WHERE c.firm_id = $1 AND c.id = $2 AND i.import_status = 'IMPORTED'
          ORDER BY i.confirmed_at DESC, i.id DESC
          LIMIT 1`,
        [firmId, caseId],
      );
      const found = imports.rows[0];
      if (!found) return [];
      const ledgers = await client.query<{
        ledger_name: string;
        tally_group: string;
        primary_group: string;
        closing_amount: string;
        closing_side: 'DR' | 'CR';
        books_line: string | null;
      }>(
        `SELECT l.ledger_name, l.tally_group, l.primary_group,
                l.closing_amount::text AS closing_amount, l.closing_side, m.books_line
           FROM accounting_import_ledgers l
           JOIN tax_cases c ON c.id = l.tax_case_id
           LEFT JOIN ledger_mappings m
             ON m.firm_id = l.firm_id AND m.client_id = c.client_id
            AND m.ledger_key = lower(btrim(l.ledger_name))
          WHERE l.import_id = $1
          ORDER BY l.position`,
        [found.id],
      );
      return [
        {
          importId: found.id,
          snapshotSha256: found.snapshot_sha256,
          companyName: found.company_name,
          periodStart: found.period_start,
          periodEnd: found.period_end,
          ledgers: ledgers.rows.map((row) => ({
            ledgerName: row.ledger_name,
            tallyGroup: row.tally_group,
            primaryGroup: row.primary_group,
            closingAmount: row.closing_amount,
            closingSide: row.closing_side,
            mappedLine: row.books_line,
          })),
        },
      ];
    });
  }

  async listCapitalTransactionsForSnapshot(
    firmId: UUID,
    caseId: UUID,
  ): Promise<CapitalTransactionSnapshotRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        asset_class: string;
        asset_identifier: string | null;
        transaction_type: string;
        acquisition_date: string | null;
        transfer_date: string | null;
        quantity: string | null;
        gross_consideration: string | null;
        transfer_expenses: string;
        acquisition_cost: string | null;
        improvement_cost: string;
        stt_amount: string;
        source_document_id: string | null;
        source_reference: string | null;
        transaction_metadata: Record<string, unknown> | null;
        version: number;
      }>(
        `SELECT t.id, t.asset_class, t.asset_identifier, t.transaction_type,
                t.acquisition_date::text AS acquisition_date, t.transfer_date::text AS transfer_date,
                t.quantity::text AS quantity, t.gross_consideration::text AS gross_consideration,
                t.transfer_expenses::text AS transfer_expenses,
                t.acquisition_cost::text AS acquisition_cost,
                t.improvement_cost::text AS improvement_cost, t.stt_amount::text AS stt_amount,
                t.source_document_id, t.source_reference, t.transaction_metadata, t.version
           FROM capital_transactions t
           JOIN tax_cases c ON c.id = t.tax_case_id
          WHERE c.firm_id = $1 AND c.id = $2
          ORDER BY t.created_at, t.id`,
        [firmId, caseId],
      );
      return rows.map((row) => ({
        id: row.id,
        assetClass: row.asset_class,
        assetIdentifier: row.asset_identifier,
        transactionType: row.transaction_type,
        acquisitionDate: row.acquisition_date,
        transferDate: row.transfer_date,
        quantity: row.quantity,
        grossConsideration: row.gross_consideration,
        transferExpenses: row.transfer_expenses,
        acquisitionCost: row.acquisition_cost,
        improvementCost: row.improvement_cost,
        sttAmount: row.stt_amount,
        sourceDocumentId: row.source_document_id,
        sourceReference: row.source_reference,
        details: row.transaction_metadata ?? {},
        version: row.version,
      }));
    });
  }

  async findTaxElection(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
  ): Promise<TaxElectionRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ElectionRow>(
        `SELECT ${ELECTION_COLUMNS} ${ELECTION_FROM}
          WHERE c.firm_id = $1 AND c.id = $2 AND e.id = $3`,
        [firmId, caseId, itemId],
      );
      return rows[0] ? mapElection(rows[0]) : null;
    });
  }

  async insertTaxElection(input: TaxElectionInsert): Promise<TaxElectionRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      let inserted;
      try {
        inserted = await client.query<{ id: string }>(
          `INSERT INTO tax_elections (
             client_id, tax_period_id, election_code, selected_value, effective_from,
             effective_to, evidence_document_id, source_reference, version,
             created_by, updated_by
           ) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$10)
           RETURNING id`,
          [
            input.clientId,
            input.taxPeriodId,
            input.electionCode,
            JSON.stringify(input.selectedValue ?? null),
            input.effectiveFrom,
            input.effectiveTo,
            input.evidenceDocumentId,
            input.sourceReference,
            input.version,
            input.actorId,
          ],
        );
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ServiceError(
            'VALIDATION_FAILED',
            `An election for ${input.electionCode} already exists for this client and tax period`,
            [
              {
                path: '/electionCode',
                code: 'DUPLICATE_ELECTION',
                message: 'Only one active election per election code is allowed for a case',
              },
            ],
          );
        }
        throw error;
      }
      const id = inserted.rows[0]?.id;
      if (!id) throw new Error('Tax election insert returned no row');
      const { rows } = await client.query<ElectionRow>(
        `SELECT ${ELECTION_COLUMNS} ${ELECTION_FROM} WHERE c.firm_id = $1 AND c.id = $2 AND e.id = $3`,
        [input.firmId, input.caseId, id],
      );
      const row = rows[0];
      if (!row) throw new Error('Tax election was not readable after insert');
      return mapElection(row);
    });
  }

  async updateTaxElection(input: TaxElectionUpdate): Promise<TaxElectionRecord | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const caseRow = await client.query<{ client_id: string; tax_period_id: string }>(
        `SELECT client_id, tax_period_id FROM tax_cases WHERE firm_id = $1 AND id = $2`,
        [input.firmId, input.caseId],
      );
      const scope = caseRow.rows[0];
      if (!scope) return null;
      const assignments: string[] = [];
      const values: unknown[] = [scope.client_id, scope.tax_period_id, input.itemId, input.expectedVersion];
      const add = (column: string, value: unknown, cast = ''): void => {
        values.push(value);
        assignments.push(`${column} = $${values.length}${cast}`);
      };
      const simple: Array<[string, string]> = [
        ['effectiveFrom', 'effective_from'],
        ['effectiveTo', 'effective_to'],
        ['evidenceDocumentId', 'evidence_document_id'],
        ['sourceReference', 'source_reference'],
      ];
      for (const [key, column] of simple) {
        const value = patchValue(input.patch, key);
        if (value !== undefined) add(column, value);
      }
      const selected = patchValue(input.patch, 'selectedValue');
      if (selected !== undefined) add('selected_value', JSON.stringify(selected), '::jsonb');
      values.push(input.actorId);
      assignments.push(`updated_by = $${values.length}`, 'updated_at = now()', 'version = version + 1');
      const updated = await client.query(
        `UPDATE tax_elections SET ${assignments.join(', ')}
          WHERE client_id = $1 AND tax_period_id = $2 AND id = $3 AND version = $4`,
        values,
      );
      // A stale If-Match must not be reported as a successful update.
      if ((updated.rowCount ?? 0) === 0) return null;
      const { rows } = await client.query<ElectionRow>(
        `SELECT ${ELECTION_COLUMNS} ${ELECTION_FROM}
          WHERE c.firm_id = $1 AND c.id = $2 AND e.id = $3`,
        [input.firmId, input.caseId, input.itemId],
      );
      return rows[0] ? mapElection(rows[0]) : null;
    });
  }

  async deleteTaxElection(
    firmId: UUID,
    caseId: UUID,
    itemId: UUID,
    expectedVersion: number,
  ): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const caseRow = await client.query<{ client_id: string; tax_period_id: string }>(
        `SELECT client_id, tax_period_id FROM tax_cases WHERE firm_id = $1 AND id = $2`,
        [firmId, caseId],
      );
      const scope = caseRow.rows[0];
      if (!scope) return false;
      const { rowCount } = await client.query(
        `DELETE FROM tax_elections
          WHERE client_id = $1 AND tax_period_id = $2 AND id = $3 AND version = $4`,
        [scope.client_id, scope.tax_period_id, itemId, expectedVersion],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  async createSnapshot(input: {
    firmId: UUID;
    caseId: UUID;
    payload: unknown;
    sha256: string;
    actorId: UUID;
  }): Promise<InputSnapshotRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        tax_case_id: string;
        snapshot_version: number;
        payload_json: unknown;
        sha256_hex: string;
        created_by: string | null;
        created_at: Date;
      }>(
        `INSERT INTO input_snapshots (
           firm_id, tax_case_id, snapshot_version, payload_json, sha256_hex, created_by
         )
         SELECT $1, $2, COALESCE(MAX(snapshot_version), 0) + 1, $3::jsonb, $4, $5
           FROM input_snapshots WHERE firm_id = $1 AND tax_case_id = $2
         RETURNING id, tax_case_id, snapshot_version, payload_json, sha256_hex,
                   created_by, created_at`,
        [input.firmId, input.caseId, JSON.stringify(input.payload), input.sha256, input.actorId],
      );
      const row = rows[0];
      if (!row) throw new Error('Input snapshot insert returned no row');
      return {
        id: row.id,
        caseId: row.tax_case_id,
        snapshotVersion: row.snapshot_version,
        payload: row.payload_json,
        sha256: row.sha256_hex,
        createdBy: row.created_by,
        createdAt: row.created_at.toISOString(),
      };
    });
  }

  async listSnapshots(firmId: UUID, caseId: UUID): Promise<InputSnapshotSummary[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        tax_case_id: string;
        snapshot_version: number;
        sha256_hex: string;
        created_by: string | null;
        created_at: Date;
      }>(
        `SELECT id, tax_case_id, snapshot_version, sha256_hex, created_by, created_at
           FROM input_snapshots
          WHERE firm_id = $1 AND tax_case_id = $2
          ORDER BY snapshot_version DESC`,
        [firmId, caseId],
      );
      return rows.map((row) => ({
        id: row.id,
        caseId: row.tax_case_id,
        snapshotVersion: row.snapshot_version,
        sha256: row.sha256_hex,
        createdBy: row.created_by,
        createdAt: row.created_at.toISOString(),
      }));
    });
  }

  async findSnapshot(
    firmId: UUID,
    caseId: UUID,
    snapshotId: UUID,
  ): Promise<InputSnapshotRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        tax_case_id: string;
        snapshot_version: number;
        payload_json: unknown;
        sha256_hex: string;
        created_by: string | null;
        created_at: Date;
      }>(
        `SELECT id, tax_case_id, snapshot_version, payload_json, sha256_hex,
                created_by, created_at
           FROM input_snapshots
          WHERE firm_id = $1 AND tax_case_id = $2 AND id = $3`,
        [firmId, caseId, snapshotId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        caseId: row.tax_case_id,
        snapshotVersion: row.snapshot_version,
        payload: row.payload_json,
        sha256: row.sha256_hex,
        createdBy: row.created_by,
        createdAt: row.created_at.toISOString(),
      };
    });
  }

  async insertReconciliation(input: {
    firmId: UUID;
    caseId: UUID;
    reconciliationType: string;
    sourceA: string;
    sourceB: string;
    summary: Record<string, unknown>;
    items: Array<Omit<ReconciliationItemRecord, 'id'>>;
    actorId: UUID;
  }): Promise<ReconciliationRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const run = await client.query<{
        id: string;
        created_at: Date;
        completed_at: Date | null;
      }>(
        `INSERT INTO reconciliation_runs (
           tax_case_id, reconciliation_type, source_a, source_b, status,
           summary_json, started_at, completed_at, created_by
         ) VALUES ($1,$2,$3,$4,'COMPLETED',$5::jsonb,now(),now(),$6)
         RETURNING id, created_at, completed_at`,
        [
          input.caseId,
          input.reconciliationType,
          input.sourceA,
          input.sourceB,
          JSON.stringify(input.summary),
          input.actorId,
        ],
      );
      const row = run.rows[0];
      if (!row) throw new Error('Reconciliation insert returned no row');
      const items: ReconciliationItemRecord[] = [];
      for (const item of input.items) {
        const inserted = await client.query<{
          id: string;
          match_status: ReconciliationItemRecord['matchStatus'];
          source_a_reference: string | null;
          source_b_reference: string | null;
          amount_a: string | null;
          amount_b: string | null;
          difference_amount: string | null;
          explanation: string | null;
          resolution_code: ReconciliationItemRecord['resolutionCode'];
          resolution_note: string | null;
          reviewed_by: string | null;
          reviewed_at: Date | null;
          version: number;
          item_data: Record<string, unknown> | null;
        }>(
          `INSERT INTO reconciliation_items (
             reconciliation_run_id, match_status, source_a_reference, source_b_reference,
             amount_a, amount_b, difference_amount, explanation, item_data
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
           RETURNING id, match_status, source_a_reference, source_b_reference,
                     amount_a, amount_b, difference_amount, explanation,
                     resolution_code, resolution_note, reviewed_by, reviewed_at, version,
                     item_data`,
          [
            row.id,
            item.matchStatus,
            item.sourceAReference,
            item.sourceBReference,
            item.amountA,
            item.amountB,
            item.differenceAmount,
            item.explanation,
            JSON.stringify(item.itemData ?? {}),
          ],
        );
        const itemRow = inserted.rows[0];
        if (!itemRow) throw new Error('Reconciliation item insert returned no row');
        items.push({
          id: itemRow.id,
          matchStatus: itemRow.match_status,
          sourceAReference: itemRow.source_a_reference,
          sourceBReference: itemRow.source_b_reference,
          amountA: itemRow.amount_a,
          amountB: itemRow.amount_b,
          differenceAmount: itemRow.difference_amount,
          explanation: itemRow.explanation,
          resolutionCode: itemRow.resolution_code,
          resolutionNote: itemRow.resolution_note,
          reviewedBy: itemRow.reviewed_by,
          reviewedAt: itemRow.reviewed_at?.toISOString() ?? null,
          version: itemRow.version,
          itemData: itemRow.item_data ?? {},
        });
      }
      return {
        id: row.id,
        caseId: input.caseId,
        reconciliationType: input.reconciliationType,
        sourceA: input.sourceA,
        sourceB: input.sourceB,
        status: 'COMPLETED',
        summary: input.summary,
        createdAt: row.created_at.toISOString(),
        completedAt: row.completed_at?.toISOString() ?? null,
        items,
      };
    });
  }

  async findReconciliation(
    firmId: UUID,
    caseId: UUID,
    runId: UUID,
  ): Promise<ReconciliationRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const runs = await client.query<{
        id: string;
        tax_case_id: string;
        reconciliation_type: string;
        source_a: string;
        source_b: string;
        status: ReconciliationRecord['status'];
        summary_json: Record<string, unknown>;
        created_at: Date;
        completed_at: Date | null;
      }>(
        `SELECT id, tax_case_id, reconciliation_type, source_a, source_b, status,
                summary_json, created_at, completed_at
           FROM reconciliation_runs WHERE tax_case_id = $1 AND id = $2`,
        [caseId, runId],
      );
      const run = runs.rows[0];
      if (!run) return null;
      const items = await client.query<{
        id: string;
        match_status: ReconciliationItemRecord['matchStatus'];
        source_a_reference: string | null;
        source_b_reference: string | null;
        amount_a: string | null;
        amount_b: string | null;
        difference_amount: string | null;
        explanation: string | null;
        resolution_code: ReconciliationItemRecord['resolutionCode'];
        resolution_note: string | null;
        reviewed_by: string | null;
        reviewed_at: Date | null;
        version: number;
        item_data: Record<string, unknown> | null;
      }>(
        `SELECT id, match_status, source_a_reference, source_b_reference, amount_a,
                amount_b, difference_amount, explanation, resolution_code,
                resolution_note, reviewed_by, reviewed_at, version, item_data
           FROM reconciliation_items WHERE reconciliation_run_id = $1 ORDER BY id`,
        [runId],
      );
      return {
        id: run.id,
        caseId: run.tax_case_id,
        reconciliationType: run.reconciliation_type,
        sourceA: run.source_a,
        sourceB: run.source_b,
        status: run.status,
        summary: run.summary_json ?? {},
        createdAt: run.created_at.toISOString(),
        completedAt: run.completed_at?.toISOString() ?? null,
        items: items.rows.map((item) => ({
          id: item.id,
          matchStatus: item.match_status,
          sourceAReference: item.source_a_reference,
          sourceBReference: item.source_b_reference,
          amountA: item.amount_a,
          amountB: item.amount_b,
          differenceAmount: item.difference_amount,
          explanation: item.explanation,
          resolutionCode: item.resolution_code,
          resolutionNote: item.resolution_note,
          reviewedBy: item.reviewed_by,
          reviewedAt: item.reviewed_at?.toISOString() ?? null,
          version: item.version,
          itemData: item.item_data ?? {},
        })),
      };
    });
  }

  async listReconciliations(
    firmId: UUID,
    caseId: UUID,
    limit: number,
  ): Promise<ReconciliationSummaryRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        reconciliation_type: string;
        source_a: string;
        source_b: string;
        status: ReconciliationSummaryRecord['status'];
        summary_json: Record<string, unknown>;
        created_at: Date;
        completed_at: Date | null;
      }>(
        `SELECT id, reconciliation_type, source_a, source_b, status, summary_json,
                created_at, completed_at
           FROM reconciliation_runs
          WHERE tax_case_id = $1
          ORDER BY created_at DESC, id DESC
          LIMIT $2`,
        [caseId, limit],
      );
      return rows.map((row) => ({
        id: row.id,
        reconciliationType: row.reconciliation_type,
        sourceA: row.source_a,
        sourceB: row.source_b,
        status: row.status,
        summary: row.summary_json ?? {},
        createdAt: row.created_at.toISOString(),
        completedAt: row.completed_at?.toISOString() ?? null,
      }));
    });
  }

  async resolveReconciliationItem(input: {
    firmId: UUID;
    caseId: UUID;
    runId: UUID;
    itemId: UUID;
    expectedVersion: number;
    resolutionCode: ResolutionCode;
    note: string;
    actorId: UUID;
    correlationId?: string;
  }): Promise<ReconciliationItemRecord> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const updated = await client.query<{
        id: string;
        match_status: ReconciliationItemRecord['matchStatus'];
        source_a_reference: string | null;
        source_b_reference: string | null;
        amount_a: string | null;
        amount_b: string | null;
        difference_amount: string | null;
        explanation: string | null;
        resolution_code: ReconciliationItemRecord['resolutionCode'];
        resolution_note: string | null;
        reviewed_by: string | null;
        reviewed_at: Date | null;
        version: number;
        item_data: Record<string, unknown> | null;
      }>(
        `UPDATE reconciliation_items i
            SET resolution_code = $4, resolution_note = $5, reviewed_by = $6,
                reviewed_at = now(), version = version + 1, updated_at = now()
           FROM reconciliation_runs r
          WHERE i.id = $1 AND i.reconciliation_run_id = r.id
            AND r.id = $2 AND r.tax_case_id = $3
            AND i.version = $7
          RETURNING i.id, i.match_status, i.source_a_reference, i.source_b_reference,
                    i.amount_a, i.amount_b, i.difference_amount, i.explanation,
                    i.resolution_code, i.resolution_note, i.reviewed_by, i.reviewed_at,
                    i.version, i.item_data`,
        [
          input.itemId,
          input.runId,
          input.caseId,
          input.resolutionCode,
          input.note,
          input.actorId,
          input.expectedVersion,
        ],
      );
      const row = updated.rows[0];
      if (!row) {
        const exists = await client.query(
          `SELECT 1 FROM reconciliation_items i
             JOIN reconciliation_runs r ON r.id = i.reconciliation_run_id
            WHERE i.id = $1 AND r.id = $2 AND r.tax_case_id = $3`,
          [input.itemId, input.runId, input.caseId],
        );
        if (exists.rowCount === 0) {
          throw new ServiceError('NOT_FOUND', 'Reconciliation item not found in this run');
        }
        throw new ServiceError(
          'PRECONDITION_FAILED',
          'The reconciliation item changed since it was read; refresh and retry',
        );
      }
      return {
        id: row.id,
        matchStatus: row.match_status,
        sourceAReference: row.source_a_reference,
        sourceBReference: row.source_b_reference,
        amountA: row.amount_a,
        amountB: row.amount_b,
        differenceAmount: row.difference_amount,
        explanation: row.explanation,
        resolutionCode: row.resolution_code,
        resolutionNote: row.resolution_note,
        reviewedBy: row.reviewed_by,
        reviewedAt: row.reviewed_at?.toISOString() ?? null,
        version: row.version,
        itemData: row.item_data ?? {},
      };
    });
  }
}
