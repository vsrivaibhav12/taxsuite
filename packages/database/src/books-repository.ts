import type {
  BooksCaseContext,
  BooksImportConfirm,
  BooksImportDetail,
  BooksImportInsert,
  BooksImportSummary,
  BooksLine,
  BooksMappingUpsert,
  BooksRepository,
  BooksSourceKind,
  BooksStatements,
  LedgerMapping,
  TrialBalanceLedger,
} from '@taxsuite/application';
import type { CaseStatus, UUID } from '@taxsuite/domain';
import type { Pool, PoolClient } from 'pg';
import { insertAuditEvent } from './audit';
import { withTenant } from './tenant';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function auditCorrelationId(correlationId?: string): string | undefined {
  return correlationId && UUID_PATTERN.test(correlationId) ? correlationId : undefined;
}

interface ImportRow {
  id: string;
  tax_case_id: string;
  source_kind: BooksSourceKind;
  import_status: BooksImportSummary['status'];
  company_name: string;
  period_start: string;
  period_end: string;
  connector_version: string | null;
  snapshot_sha256: string;
  record_counts: { ledgers?: number };
  statements: BooksStatements;
  imported_at: Date;
  imported_by: string | null;
  confirmed_at: Date | null;
  confirmed_by: string | null;
}

const IMPORT_COLUMNS = `
  i.id, i.tax_case_id, i.source_kind, i.import_status, i.company_name,
  i.period_start::text AS period_start, i.period_end::text AS period_end,
  i.connector_version, i.snapshot_sha256, i.record_counts,
  i.details_json -> 'statements' AS statements,
  i.imported_at, i.imported_by, i.confirmed_at, i.confirmed_by`;

function toSummary(row: ImportRow): BooksImportSummary {
  return {
    id: row.id,
    caseId: row.tax_case_id,
    sourceKind: row.source_kind,
    status: row.import_status,
    companyName: row.company_name,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    connectorVersion: row.connector_version,
    snapshotSha256: row.snapshot_sha256,
    ledgerCount: row.record_counts.ledgers ?? 0,
    statements: row.statements,
    importedAt: row.imported_at.toISOString(),
    importedBy: row.imported_by,
    confirmedAt: row.confirmed_at ? row.confirmed_at.toISOString() : null,
    confirmedBy: row.confirmed_by,
  };
}

async function selectImport(
  client: PoolClient,
  caseId: UUID,
  importId: UUID,
): Promise<BooksImportSummary | null> {
  const { rows } = await client.query<ImportRow>(
    `SELECT ${IMPORT_COLUMNS} FROM accounting_imports i WHERE i.id = $1 AND i.tax_case_id = $2`,
    [importId, caseId],
  );
  return rows[0] ? toSummary(rows[0]) : null;
}

export class PgBooksRepository implements BooksRepository {
  constructor(private readonly pool: Pool) {}

  findCase(firmId: UUID, caseId: UUID): Promise<BooksCaseContext | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        client_id: string;
        status: CaseStatus;
        period_start: string;
        period_end: string;
      }>(
        `SELECT c.id, c.client_id, c.status,
                p.period_start::text AS period_start, p.period_end::text AS period_end
           FROM tax_cases c JOIN tax_periods p ON p.id = c.tax_period_id
          WHERE c.id = $1 AND c.firm_id = $2`,
        [caseId, firmId],
      );
      const row = rows[0];
      return row
        ? {
            id: row.id,
            clientId: row.client_id,
            status: row.status,
            periodStart: row.period_start,
            periodEnd: row.period_end,
          }
        : null;
    });
  }

  hasImportWithSnapshot(firmId: UUID, caseId: UUID, snapshotSha256: string): Promise<boolean> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rowCount } = await client.query(
        'SELECT 1 FROM accounting_imports WHERE tax_case_id = $1 AND snapshot_sha256 = $2',
        [caseId, snapshotSha256],
      );
      return (rowCount ?? 0) > 0;
    });
  }

  insertImport(input: BooksImportInsert): Promise<BooksImportSummary> {
    const tb = input.trialBalance;
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO accounting_imports (
           tax_case_id, source_system, source_kind, connector_version, company_identifier,
           company_name, period_start, period_end, snapshot_sha256, import_status,
           record_counts, imported_by, imported_at, details_json
         ) VALUES ($1, 'TALLY', $2, $3, $4, $5, $6, $7, $8, 'REVIEW_REQUIRED',
                   $9::jsonb, $10, now(), $11::jsonb)
         RETURNING id`,
        [
          input.caseId,
          input.sourceKind,
          tb.connectorVersion ?? null,
          tb.company.guid ?? null,
          tb.company.name,
          tb.periodStart,
          tb.periodEnd,
          input.snapshotSha256,
          JSON.stringify({ ledgers: tb.ledgers.length }),
          input.actorId,
          JSON.stringify({ statements: input.statements }),
        ],
      );
      const importId = rows[0]?.id;
      if (!importId) throw new Error('Books import insert returned no row');

      // One statement for the whole snapshot: a trial balance can hold thousands of ledgers.
      const ledgers: readonly TrialBalanceLedger[] = tb.ledgers;
      await client.query(
        `INSERT INTO accounting_import_ledgers (
           firm_id, tax_case_id, import_id, position, ledger_name, tally_group, primary_group,
           opening_amount, opening_side, debit_amount, credit_amount, closing_amount, closing_side
         )
         SELECT $1, $2, $3, t.position, t.ledger_name, t.tally_group, t.primary_group,
                t.opening_amount, t.opening_side, t.debit_amount, t.credit_amount,
                t.closing_amount, t.closing_side
           FROM unnest(
             $4::int[], $5::text[], $6::text[], $7::text[], $8::numeric[], $9::text[],
             $10::numeric[], $11::numeric[], $12::numeric[], $13::text[]
           ) AS t(position, ledger_name, tally_group, primary_group, opening_amount, opening_side,
                  debit_amount, credit_amount, closing_amount, closing_side)`,
        [
          input.firmId,
          input.caseId,
          importId,
          ledgers.map((_, index) => index),
          ledgers.map((l) => l.ledgerName),
          ledgers.map((l) => l.tallyGroup),
          ledgers.map((l) => l.primaryGroup),
          ledgers.map((l) => l.opening.amount),
          ledgers.map((l) => l.opening.side),
          ledgers.map((l) => l.debit),
          ledgers.map((l) => l.credit),
          ledgers.map((l) => l.closing.amount),
          ledgers.map((l) => l.closing.side),
        ],
      );

      const created = await selectImport(client, input.caseId, importId);
      if (!created) throw new Error('Books import was not readable after insert');
      const correlationId = auditCorrelationId(input.correlationId);
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.actorId,
        caseId: input.caseId,
        entityType: 'BOOKS_IMPORT',
        entityId: importId,
        actionCode: 'CREATE',
        // Hashes and counts only: no ledger names or amounts in the audit trail.
        after: {
          sourceKind: input.sourceKind,
          snapshotSha256: input.snapshotSha256,
          ledgerCount: ledgers.length,
          trialBalanceDifference: input.statements.trialBalance.difference,
        },
        ...(correlationId !== undefined ? { correlationId } : {}),
      });
      return created;
    });
  }

  listImports(firmId: UUID, caseId: UUID): Promise<BooksImportSummary[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<ImportRow>(
        `SELECT ${IMPORT_COLUMNS} FROM accounting_imports i
          WHERE i.tax_case_id = $1 ORDER BY i.imported_at DESC, i.id`,
        [caseId],
      );
      return rows.map(toSummary);
    });
  }

  getImport(firmId: UUID, caseId: UUID, importId: UUID): Promise<BooksImportDetail | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const summary = await selectImport(client, caseId, importId);
      if (!summary) return null;
      const ledgerRows = await client.query<{
        ledger_name: string;
        tally_group: string;
        primary_group: string;
        opening_amount: string;
        opening_side: 'DR' | 'CR';
        debit_amount: string;
        credit_amount: string;
        closing_amount: string;
        closing_side: 'DR' | 'CR';
      }>(
        `SELECT ledger_name, tally_group, primary_group, opening_amount::text, opening_side,
                debit_amount::text, credit_amount::text, closing_amount::text, closing_side
           FROM accounting_import_ledgers WHERE import_id = $1 ORDER BY position`,
        [importId],
      );
      const mappingRows = await client.query<{ ledger_name: string; books_line: BooksLine }>(
        `SELECT l.ledger_name, m.books_line
           FROM accounting_import_ledgers l
           JOIN tax_cases c ON c.id = l.tax_case_id
           JOIN ledger_mappings m
             ON m.firm_id = l.firm_id AND m.client_id = c.client_id
            AND m.ledger_key = lower(btrim(l.ledger_name))
          WHERE l.import_id = $1 ORDER BY l.position`,
        [importId],
      );
      return {
        ...summary,
        ledgers: ledgerRows.rows.map((r) => ({
          ledgerName: r.ledger_name,
          tallyGroup: r.tally_group,
          primaryGroup: r.primary_group,
          opening: { amount: r.opening_amount, side: r.opening_side },
          debit: r.debit_amount,
          credit: r.credit_amount,
          closing: { amount: r.closing_amount, side: r.closing_side },
        })),
        mappings: mappingRows.rows.map((r) => ({ ledgerName: r.ledger_name, line: r.books_line })),
      };
    });
  }

  confirmImport(input: BooksImportConfirm): Promise<BooksImportSummary | null> {
    return withTenant(this.pool, input.firmId, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE accounting_imports
            SET import_status = 'IMPORTED', confirmed_by = $3, confirmed_at = now()
          WHERE id = $1 AND tax_case_id = $2 AND import_status = 'REVIEW_REQUIRED'`,
        [input.importId, input.caseId, input.actorId],
      );
      if ((rowCount ?? 0) === 0) return null;
      const confirmed = await selectImport(client, input.caseId, input.importId);
      const correlationId = auditCorrelationId(input.correlationId);
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.actorId,
        caseId: input.caseId,
        entityType: 'BOOKS_IMPORT',
        entityId: input.importId,
        actionCode: 'CONFIRM',
        after: { snapshotSha256: confirmed?.snapshotSha256 },
        ...(correlationId !== undefined ? { correlationId } : {}),
      });
      return confirmed;
    });
  }

  upsertMappings(input: BooksMappingUpsert): Promise<LedgerMapping[]> {
    return withTenant(this.pool, input.firmId, async (client) => {
      await client.query(
        `INSERT INTO ledger_mappings (firm_id, client_id, ledger_name, books_line, updated_by)
         SELECT $1, $2, t.ledger_name, t.books_line, $3
           FROM unnest($4::text[], $5::text[]) AS t(ledger_name, books_line)
         ON CONFLICT (firm_id, client_id, ledger_key) DO UPDATE
           SET ledger_name = EXCLUDED.ledger_name, books_line = EXCLUDED.books_line,
               updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [
          input.firmId,
          input.clientId,
          input.actorId,
          input.mappings.map((m) => m.ledgerName),
          input.mappings.map((m) => m.line),
        ],
      );
      const correlationId = auditCorrelationId(input.correlationId);
      await insertAuditEvent(client, {
        firmId: input.firmId,
        actorId: input.actorId,
        caseId: input.caseId,
        entityType: 'LEDGER_MAPPING',
        entityId: null,
        actionCode: 'UPSERT',
        after: { clientId: input.clientId, count: input.mappings.length },
        ...(correlationId !== undefined ? { correlationId } : {}),
      });
      return input.mappings;
    });
  }
}
