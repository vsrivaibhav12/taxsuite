import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { requireAppDatabaseUrl } from '../src/test-support';
import { inspectRuntimeRole } from '../src/role-guard';
import { setTenant, withTenant } from '../src/tenant';

const connectionString = requireAppDatabaseUrl('database schema');
const suite = connectionString ? describe : describe.skip;

const FIRM_A = '11111111-1111-4111-8111-111111111111';
const FIRM_B = '22222222-2222-4222-8222-222222222222';
const USER_A = '33333333-3333-4333-8333-333333333333';
const CLIENT_A = '44444444-4444-4444-8444-444444444444';
const CLIENT_B = '55555555-5555-4555-8555-555555555555';
const PERIOD = '66666666-6666-4666-8666-666666666666';
const CASE_A = '77777777-7777-4777-8777-777777777777';
const FIRM_C = randomUUID();
const CLIENT_C = randomUUID();
const PERIOD_C = randomUUID();
const PERIOD_C_CODE = `FY2025-26-TENANT-${randomUUID().slice(0, 8)}`;
const CASE_C = randomUUID();

const SHA = 'a'.repeat(64);

interface Seed {
  caseA: string;
  clientA: string;
  clientB: string;
  period: string;
}

suite('database schema and tenant isolation', () => {
  let pool: Pool;
  let client: PoolClient;

  beforeAll(async () => {
    pool = new Pool({ connectionString, max: 4 });
    client = await pool.connect();
    const { rows } = await client.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    if (rows[0]?.rolsuper || rows[0]?.rolbypassrls) {
      throw new Error(
        'Integration tests must connect as a non-superuser role (DATABASE_APP_URL): ' +
          'superusers bypass row-level security.',
      );
    }
  });

  afterAll(async () => {
    client.release();
    await pool.end();
  });

  beforeEach(async () => {
    await client.query('BEGIN');
    await setTenant(client, FIRM_A);
    await seed(client);
  });

  afterEach(async () => {
    await client.query('ROLLBACK');
  });

  async function expectPgError(code: string, run: () => Promise<unknown>): Promise<void> {
    await client.query('SAVEPOINT expected_error');
    try {
      await run();
      throw new Error(`Expected PostgreSQL error ${code}, but the statement succeeded`);
    } catch (error) {
      const pgError = error as { code?: string };
      if (pgError.code !== code) throw error;
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT expected_error');
    }
  }

  async function seed(c: PoolClient): Promise<Seed> {
    await setTenant(c, FIRM_A);
    await c.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1, 'Firm A', 'Firm A')`, [
      FIRM_A,
    ]);
    await c.query(
      `INSERT INTO clients (id, firm_id, client_kind, display_name)
       VALUES ($1, $2, 'INDIVIDUAL', 'Client A')`,
      [CLIENT_A, FIRM_A],
    );

    await setTenant(c, FIRM_B);
    await c.query(`INSERT INTO firms (id, legal_name, display_name) VALUES ($1, 'Firm B', 'Firm B')`, [
      FIRM_B,
    ]);
    await c.query(
      `INSERT INTO clients (id, firm_id, client_kind, display_name)
       VALUES ($1, $2, 'INDIVIDUAL', 'Client B')`,
      [CLIENT_B, FIRM_B],
    );

    await setTenant(c, FIRM_A);
    await c.query(
      `INSERT INTO app_users (id, email, full_name) VALUES ($1, 'preparer@example.test', 'Preparer')`,
      [USER_A],
    );
    await c.query(
      `INSERT INTO tax_periods (id, framework, period_kind, period_code, period_start, period_end)
       VALUES ($1, 'ACT_1961', 'FINANCIAL_YEAR', 'FY2025-26-TEST', DATE '2025-04-01', DATE '2026-03-31')`,
      [PERIOD],
    );
    await c.query(
      `INSERT INTO tax_cases (id, firm_id, client_id, tax_period_id)
       VALUES ($1, $2, $3, $4)`,
      [CASE_A, FIRM_A, CLIENT_A, PERIOD],
    );
    return { caseA: CASE_A, clientA: CLIENT_A, clientB: CLIENT_B, period: PERIOD };
  }

  it('applies every migration in order and records it', async () => {
    const { rows } = await client.query<{ version: string }>(
      `SELECT version FROM schema_migrations ORDER BY version`,
    );
    expect(rows.map((row) => row.version)).toEqual([
      '001_initial_schema',
      '002_row_level_security',
      '003_sessions_and_oidc',
      '004_document_workflow_and_input_provenance',
      '005_document_intelligence',
      '006_privilege_separation',
      '007_computation_runs',
      '008_calculation_run_supersede_after_insert',
      '009_election_uniqueness',
      '010_reconciliation_rejected_resolution',
      '011_taxpayer_identities',
      '012_return_package_reviews',
      '013_return_package_refreeze',
      '014_stage0b_control_plane',
      '015_capital_losses_concurrency_and_revisions',
      '016_case_notices',
      '017_practice_ops',
      '018_ay2026_27_rule_release',
      '019_itr1_release_rows',
      '020_itr4_release_rows',
      '021_itr2_release_rows',
      '022_foreign_key_lookup_indexes',
      '023_books_trial_balance',
      '024_ledger_statement_lines',
      '025_itr3_release_rows',
      '026_portal_fetch_runs',
      '027_manufacturing_statement_lines',
      '028_runtime_role_grants',
      '029_tds_cross_year_ledger',
      '030_firm_express_policy',
      '031_firm_partner_proposals',
    ]);
  });

  it('rejects a tax case whose client belongs to another firm', async () => {
    await expectPgError('23503', () =>
      client.query(
        `INSERT INTO tax_cases (firm_id, client_id, tax_period_id) VALUES ($1, $2, $3)`,
        [FIRM_A, CLIENT_B, PERIOD],
      ),
    );
  });

  it('rejects a source document whose case belongs to another firm', async () => {
    await setTenant(client, FIRM_B);
    await expectPgError('23503', () =>
      client.query(
        `INSERT INTO source_documents
           (firm_id, tax_case_id, document_type, original_filename, mime_type, file_size_bytes, object_storage_key)
         VALUES ($1, $2, 'FORM16', 'form16.pdf', 'application/pdf', 10, 'firms/b/cases/a/form16.pdf')`,
        [FIRM_B, CASE_A],
      ),
    );
    await setTenant(client, FIRM_A);
  });

  it('deduplicates active document bytes but permits re-upload after rejection', async () => {
    const insert = (key: string, status: string) =>
      client.query(
        `INSERT INTO source_documents
           (firm_id, tax_case_id, document_type, original_filename, mime_type, file_size_bytes,
            object_storage_key, sha256_hex, status)
         VALUES ($1, $2, 'FORM16', 'form16.pdf', 'application/pdf', 10, $3, $4, $5::document_status)`,
        [FIRM_A, CASE_A, key, SHA, status],
      );

    await insert('firms/a/cases/a/form16-1.pdf', 'UPLOADED');
    await expectPgError('23505', () => insert('firms/a/cases/a/form16-2.pdf', 'UPLOADED'));

    await client.query(
      `UPDATE source_documents SET status = 'REJECTED' WHERE object_storage_key = 'firms/a/cases/a/form16-1.pdf'`,
    );
    await insert('firms/a/cases/a/form16-3.pdf', 'UPLOADED');

    const { rows } = await client.query(`SELECT count(*)::int AS n FROM source_documents`);
    expect(rows[0].n).toBe(2);
  });

  it('updates updated_at through the trigger', async () => {
    await client.query(
      `UPDATE clients SET display_name = 'Renamed', updated_at = TIMESTAMPTZ '2000-01-01' WHERE id = $1`,
      [CLIENT_A],
    );
    const { rows } = await client.query<{ fresh: boolean }>(
      `SELECT updated_at > TIMESTAMPTZ '2020-01-01' AS fresh FROM clients WHERE id = $1`,
      [CLIENT_A],
    );
    expect(rows[0].fresh).toBe(true);
  });

  it('keeps audit events append-only through grants and triggers', async () => {
    await client.query(
      `INSERT INTO audit_events (firm_id, actor_user_id, tax_case_id, entity_type, entity_id, action_code)
       VALUES ($1, $2, $3, 'tax_case', $3, 'CASE_OPENED')`,
      [FIRM_A, USER_A, CASE_A],
    );
    // Grants deny the mutation before the append-only trigger can fire.
    await expectPgError('42501', () =>
      client.query(`UPDATE audit_events SET action_code = 'CHANGED'`),
    );
    await expectPgError('42501', () => client.query(`DELETE FROM audit_events`));
  });

  it('enforces the legal-framework to period-kind pairing', async () => {
    await expectPgError('23514', () =>
      client.query(
        `INSERT INTO tax_periods (framework, period_kind, period_code, period_start, period_end)
         VALUES ('ACT_1961', 'TAX_YEAR', 'BAD-PAIR', DATE '2025-04-01', DATE '2026-03-31')`,
      ),
    );
  });

  it('requires complete FX provenance for non-INR income', async () => {
    await expectPgError('23514', () =>
      client.query(
        `INSERT INTO income_items (tax_case_id, head_code, gross_amount, original_currency_code)
         VALUES ($1, 'OTHER_SOURCES', 100, 'USD')`,
        [CASE_A],
      ),
    );
    await client.query(
      `INSERT INTO income_items
         (tax_case_id, head_code, gross_amount, original_currency_code, original_gross_amount,
          exchange_rate_to_inr, exchange_rate_date, exchange_rate_source, conversion_rule_reference)
       VALUES ($1, 'OTHER_SOURCES', 8300, 'USD', 100, 83, DATE '2025-06-30', 'SBI TT', 'RULE-REF')`,
      [CASE_A],
    );
    const { rows } = await client.query(`SELECT count(*)::int AS n FROM income_items`);
    expect(rows[0].n).toBe(1);
  });

  it('allows only one active election per client, period and election code', async () => {
    const insert = (code: string, value: string) =>
      client.query(
        `INSERT INTO tax_elections (client_id, tax_period_id, election_code, selected_value)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [CLIENT_A, PERIOD, code, JSON.stringify(value)],
      );
    await insert('REGIME_PREFERENCE', 'OLD_REGIME');
    await expectPgError('23505', () => insert('REGIME_PREFERENCE', 'NEW_REGIME'));
    await insert('OTHER_ELECTION', 'ANY');
    const { rows } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM tax_elections`,
    );
    expect(rows[0].n).toBe(2);
  });

  it('isolates server sessions and looks them up before a tenant exists', async () => {
    const tokenHash = 'b'.repeat(64);
    await client.query(
      `INSERT INTO user_sessions
         (user_id, firm_id, token_hash, csrf_hash, idp_subject, idp_realm, expires_at)
       VALUES ($1, $2, $3, $4, 'subject', 'realm', now() + interval '1 hour')`,
      [USER_A, FIRM_A, tokenHash, 'c'.repeat(64)],
    );

    const visible = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM user_sessions`,
    );
    expect(visible.rows[0]?.n).toBe(1);

    await setTenant(client, FIRM_B);
    const hidden = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM user_sessions`,
    );
    expect(hidden.rows[0]?.n).toBe(0);

    const lookup = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app_session_by_token_hash($1)`,
      [tokenHash],
    );
    expect(lookup.rows[0]?.n).toBe(1);

    await expectPgError('42501', () =>
      client.query(
        `INSERT INTO user_sessions
           (user_id, firm_id, token_hash, csrf_hash, idp_subject, idp_realm, expires_at)
         VALUES ($1, $2, $3, $4, 'subject', 'realm', now() + interval '1 hour')`,
        [USER_A, FIRM_A, 'd'.repeat(64), 'e'.repeat(64)],
      ),
    );
    await setTenant(client, FIRM_A);
  });

  it('hides another firm’s rows and fails closed without a tenant', async () => {
    const count = async () => {
      const { rows } = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM clients`);
      return rows[0].n;
    };

    expect(await count()).toBe(1);

    await setTenant(client, FIRM_B);
    expect(await count()).toBe(1);
    const { rows } = await client.query<{ id: string }>(`SELECT id FROM clients`);
    expect(rows[0].id).toBe(CLIENT_B);

    await expectPgError('42501', () =>
      client.query(
        `INSERT INTO clients (firm_id, client_kind, display_name)
         VALUES ($1, 'INDIVIDUAL', 'Intruder')`,
        [FIRM_A],
      ),
    );

    await client.query(`SELECT set_config('app.current_firm_id', '', true)`);
    expect(await count()).toBe(0);
  });

  it('scopes child and grandchild rows through their parent case', async () => {
    await client.query(
      `INSERT INTO income_items (tax_case_id, head_code, gross_amount)
       VALUES ($1, 'SALARY', 1000)`,
      [CASE_A],
    );
    await client.query(
      `INSERT INTO source_documents
         (firm_id, tax_case_id, document_type, original_filename, mime_type, file_size_bytes, object_storage_key)
       VALUES ($1, $2, 'FORM16', 'form16.pdf', 'application/pdf', 10, 'firms/a/cases/a/form16.pdf')`,
      [FIRM_A, CASE_A],
    );
    const doc = await client.query<{ id: string }>(`SELECT id FROM source_documents LIMIT 1`);
    await client.query(
      `INSERT INTO document_extraction_runs (source_document_id, extractor_name, extractor_version, status)
       VALUES ($1, 'test', '1', 'SUCCEEDED')`,
      [doc.rows[0].id],
    );
    const run = await client.query<{ id: string }>(`SELECT id FROM document_extraction_runs LIMIT 1`);
    await client.query(
      `INSERT INTO extracted_facts (extraction_run_id, fact_code, extracted_value, confidence)
       VALUES ($1, 'salary.gross', '{"value":"1000"}'::jsonb, 0.9)`,
      [run.rows[0].id],
    );

    await setTenant(client, FIRM_B);
    const counts = await client.query<{ income: number; runs: number; facts: number }>(
      `SELECT
         (SELECT count(*)::int FROM income_items) AS income,
         (SELECT count(*)::int FROM document_extraction_runs) AS runs,
         (SELECT count(*)::int FROM extracted_facts) AS facts`,
    );
    expect(counts.rows[0]).toEqual({ income: 0, runs: 0, facts: 0 });

    await expectPgError('42501', () =>
      client.query(
        `INSERT INTO income_items (tax_case_id, head_code, gross_amount)
         VALUES ($1, 'SALARY', 1000)`,
        [CASE_A],
      ),
    );
    await setTenant(client, FIRM_A);
  });

  it('connects as a non-owner role without RLS bypass', async () => {
    const report = await inspectRuntimeRole(pool);
    expect(report.isSuperuser).toBe(false);
    expect(report.bypassRls).toBe(false);
    expect(report.ownedApplicationTables).toBe(0);
  });

  it('denies writes to the migration ledger and append-only tables', async () => {
    const { rows } = await client.query<Record<string, boolean>>(
      `SELECT
         has_table_privilege(current_user, 'schema_migrations', 'INSERT') AS ledger_insert,
         has_table_privilege(current_user, 'schema_migrations', 'UPDATE') AS ledger_update,
         has_table_privilege(current_user, 'schema_migrations', 'DELETE') AS ledger_delete,
         has_table_privilege(current_user, 'audit_events', 'UPDATE') AS audit_update,
         has_table_privilege(current_user, 'audit_events', 'DELETE') AS audit_delete,
         has_table_privilege(current_user, 'tax_input_revisions', 'UPDATE') AS revision_update,
         has_table_privilege(current_user, 'tax_input_revisions', 'DELETE') AS revision_delete,
         has_table_privilege(current_user, 'input_snapshots', 'UPDATE') AS snapshot_update,
         has_table_privilege(current_user, 'input_snapshots', 'DELETE') AS snapshot_delete,
         has_table_privilege(current_user, 'extracted_fact_history', 'UPDATE') AS history_update,
         has_table_privilege(current_user, 'extracted_fact_history', 'DELETE') AS history_delete,
         has_table_privilege(current_user, 'audit_events', 'TRUNCATE') AS audit_truncate,
         has_table_privilege(current_user, 'income_items', 'TRUNCATE') AS income_truncate`,
    );
    expect(rows[0]).toEqual({
      ledger_insert: false,
      ledger_update: false,
      ledger_delete: false,
      audit_update: false,
      audit_delete: false,
      revision_update: false,
      revision_delete: false,
      snapshot_update: false,
      snapshot_delete: false,
      history_update: false,
      history_delete: false,
      audit_truncate: false,
      income_truncate: false,
    });
    await expectPgError('42501', () =>
      client.query(`INSERT INTO schema_migrations (version, checksum) VALUES ('999', 'x')`),
    );
    await expectPgError('42501', () => client.query(`TRUNCATE income_items`));
  });

  it('restricts the worker role identically when DATABASE_WORKER_URL is configured', async () => {
    const workerUrl = process.env.DATABASE_WORKER_URL;
    if (!workerUrl) {
      console.warn(
        '[database schema] worker privilege check skipped: DATABASE_WORKER_URL is not set',
      );
      return;
    }
    const workerPool = new Pool({ connectionString: workerUrl, max: 1 });
    try {
      const report = await inspectRuntimeRole(workerPool);
      expect(report.isSuperuser).toBe(false);
      expect(report.bypassRls).toBe(false);
      expect(report.ownedApplicationTables).toBe(0);
      const { rows } = await workerPool.query<Record<string, boolean>>(
        `SELECT
           has_table_privilege(current_user, 'schema_migrations', 'INSERT') AS ledger_insert,
           has_table_privilege(current_user, 'audit_events', 'UPDATE') AS audit_update,
           has_table_privilege(current_user, 'income_items', 'TRUNCATE') AS income_truncate,
           has_table_privilege(current_user, 'case_notices', 'SELECT') AS notices_select,
           has_table_privilege(current_user, 'case_notices', 'INSERT') AS notices_insert,
           has_table_privilege(current_user, 'case_notices', 'UPDATE') AS notices_update,
           has_table_privilege(current_user, 'case_notices', 'DELETE') AS notices_delete,
           has_table_privilege(current_user, 'case_notice_documents', 'SELECT') AS notice_docs_select,
           has_table_privilege(current_user, 'case_notice_documents', 'INSERT') AS notice_docs_insert,
           has_table_privilege(current_user, 'case_notice_documents', 'UPDATE') AS notice_docs_update,
           has_table_privilege(current_user, 'case_notice_documents', 'DELETE') AS notice_docs_delete`,
      );
      expect(rows[0]).toEqual({
        ledger_insert: false,
        audit_update: false,
        income_truncate: false,
        notices_select: true,
        notices_insert: true,
        notices_update: true,
        notices_delete: true,
        notice_docs_select: true,
        notice_docs_insert: true,
        notice_docs_update: true,
        notice_docs_delete: true,
      });
    } finally {
      await workerPool.end();
    }
  });

  it('propagates tenant scope through withTenant and rolls back on error', async () => {
    const visible = await withTenant(pool, FIRM_C, async (c) => {
      await c.query(
        `INSERT INTO firms (id, legal_name, display_name) VALUES ($1, 'Firm C', 'Firm C')`,
        [FIRM_C],
      );
      await c.query(
        `INSERT INTO clients (id, firm_id, client_kind, display_name)
         VALUES ($1, $2, 'INDIVIDUAL', 'Client C')`,
        [CLIENT_C, FIRM_C],
      );
      await c.query(
        `INSERT INTO tax_periods (id, framework, period_kind, period_code, period_start, period_end)
         VALUES ($1, 'ACT_1961', 'FINANCIAL_YEAR', $2, DATE '2025-04-01', DATE '2026-03-31')`,
        [PERIOD_C, PERIOD_C_CODE],
      );
      await c.query(
        `INSERT INTO tax_cases (id, firm_id, client_id, tax_period_id) VALUES ($1, $2, $3, $4)`,
        [CASE_C, FIRM_C, CLIENT_C, PERIOD_C],
      );
      const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM tax_cases`);
      return rows[0].n;
    });
    expect(visible).toBe(1);

    await expect(
      withTenant(pool, FIRM_C, async (c) => {
        await c.query(
          `INSERT INTO clients (firm_id, client_kind, display_name)
           VALUES ($1, 'INDIVIDUAL', 'Wrong firm')`,
          [FIRM_B],
        );
      }),
    ).rejects.toMatchObject({ code: '42501' });

    const remaining = await withTenant(pool, FIRM_C, async (c) => {
      const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM clients`);
      return rows[0].n;
    });
    expect(remaining).toBe(1);
    // Runtime roles have no DELETE on firms/clients/tax_cases; fixtures use
    // per-run identifiers and remain in the development database.
  });

  it('enforces case_notices and case_notice_documents composite constraints, checks, triggers, and cascade', async () => {
    const userB = randomUUID();
    const clientA2 = randomUUID();
    const caseA2 = randomUUID();
    const docA1 = randomUUID();
    const docA2 = randomUUID();
    const docB1 = randomUUID();
    const caseB = randomUUID();

    await client.query(
      `INSERT INTO app_users (id, email, full_name) VALUES ($1, 'firmb@example.test', 'Firm B User')`,
      [userB],
    );
    await client.query(
      `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1, $2, 'TAX_PREPARER')`,
      [FIRM_A, USER_A],
    );
    await client.query(
      `INSERT INTO clients (id, firm_id, client_kind, display_name)
       VALUES ($1, $2, 'INDIVIDUAL', 'Client A2')`,
      [clientA2, FIRM_A],
    );
    await client.query(
      `INSERT INTO tax_cases (id, firm_id, client_id, tax_period_id)
       VALUES ($1, $2, $3, $4)`,
      [caseA2, FIRM_A, clientA2, PERIOD],
    );
    await client.query(
      `INSERT INTO source_documents
         (id, firm_id, tax_case_id, document_type, original_filename, mime_type, file_size_bytes, object_storage_key)
       VALUES
         ($1, $2, $3, 'OTHER', 'notice-a1.pdf', 'application/pdf', 128, 'firms/a/cases/a/notice-a1.pdf'),
         ($4, $2, $5, 'OTHER', 'notice-a2.pdf', 'application/pdf', 128, 'firms/a/cases/a2/notice-a2.pdf')`,
      [docA1, FIRM_A, CASE_A, docA2, caseA2],
    );

    await setTenant(client, FIRM_B);
    await client.query(
      `INSERT INTO firm_memberships (firm_id, user_id, role_code) VALUES ($1, $2, 'TAX_PREPARER')`,
      [FIRM_B, userB],
    );
    await client.query(
      `INSERT INTO tax_cases (id, firm_id, client_id, tax_period_id)
       VALUES ($1, $2, $3, $4)`,
      [caseB, FIRM_B, CLIENT_B, PERIOD],
    );
    await client.query(
      `INSERT INTO source_documents
         (id, firm_id, tax_case_id, document_type, original_filename, mime_type, file_size_bytes, object_storage_key)
       VALUES ($1, $2, $3, 'OTHER', 'notice-b1.pdf', 'application/pdf', 128, 'firms/b/cases/b/notice-b1.pdf')`,
      [docB1, FIRM_B, caseB],
    );
    await setTenant(client, FIRM_A);

    // Rejects mismatched (firm_id, client_id, tax_case_id) within the same firm and across firms.
    await expectPgError('23503', () =>
      client.query(
        `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label)
         VALUES ($1, $2, $3, 'Section 143(1)')`,
        [FIRM_A, clientA2, CASE_A],
      ),
    );
    await expectPgError('23503', () =>
      client.query(
        `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label)
         VALUES ($1, $2, $3, 'Section 143(1)')`,
        [FIRM_A, CLIENT_B, CASE_A],
      ),
    );

    // Rejects cross-firm assignee_user_id not in FIRM_A's firm_memberships.
    await expectPgError('23503', () =>
      client.query(
        `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label, assignee_user_id)
         VALUES ($1, $2, $3, 'Section 143(1)', $4)`,
        [FIRM_A, CLIENT_A, CASE_A, userB],
      ),
    );

    // Check constraints on notice_type_label, reference_number, status, and notes.
    await expectPgError('23514', () =>
      client.query(
        `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label)
         VALUES ($1, $2, $3, '   ')`,
        [FIRM_A, CLIENT_A, CASE_A],
      ),
    );
    await expectPgError('23514', () =>
      client.query(
        `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label, reference_number)
         VALUES ($1, $2, $3, 'Section 143(1)', '   ')`,
        [FIRM_A, CLIENT_A, CASE_A],
      ),
    );
    await expectPgError('23514', () =>
      client.query(
        `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label, status)
         VALUES ($1, $2, $3, 'Section 143(1)', 'UNKNOWN')`,
        [FIRM_A, CLIENT_A, CASE_A],
      ),
    );
    await expectPgError('23514', () =>
      client.query(
        `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label, notes)
         VALUES ($1, $2, $3, 'Section 143(1)', $4)`,
        [FIRM_A, CLIENT_A, CASE_A, 'x'.repeat(4001)],
      ),
    );

    // Valid inserts with assignee_user_id = USER_A and NULL assignee.
    const { rows: inserted } = await client.query<{ id: string }>(
      `INSERT INTO case_notices
         (firm_id, client_id, tax_case_id, notice_type_label, reference_number, received_date, due_date, assignee_user_id, notes, created_by, updated_by)
       VALUES ($1, $2, $3, 'Section 143(1) Intimation', 'DIN-143-01', DATE '2026-08-01', DATE '2026-08-31', $4, 'Awaiting document check', $4, $4)
       RETURNING id`,
      [FIRM_A, CLIENT_A, CASE_A, USER_A],
    );
    const noticeId = inserted[0].id;

    await client.query(
      `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label, assignee_user_id)
       VALUES ($1, $2, $3, 'Defective Return 139(9)', NULL)`,
      [FIRM_A, CLIENT_A, CASE_A],
    );

    // set_updated_at() trigger fires on UPDATE.
    await client.query(
      `UPDATE case_notices
          SET status = 'IN_PROGRESS', updated_at = TIMESTAMPTZ '2000-01-01'
        WHERE id = $1`,
      [noticeId],
    );
    const { rows: updatedCheck } = await client.query<{ fresh: boolean }>(
      `SELECT updated_at > TIMESTAMPTZ '2020-01-01' AS fresh FROM case_notices WHERE id = $1`,
      [noticeId],
    );
    expect(updatedCheck[0].fresh).toBe(true);

    // case_notice_documents rejects documents from another case (same firm) or another firm.
    await expectPgError('23503', () =>
      client.query(
        `INSERT INTO case_notice_documents (firm_id, tax_case_id, notice_id, source_document_id, linked_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [FIRM_A, CASE_A, noticeId, docA2, USER_A],
      ),
    );
    await expectPgError('23503', () =>
      client.query(
        `INSERT INTO case_notice_documents (firm_id, tax_case_id, notice_id, source_document_id, linked_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [FIRM_A, CASE_A, noticeId, docB1, USER_A],
      ),
    );

    // Valid document link, followed by ON DELETE CASCADE when deleting the notice.
    await client.query(
      `INSERT INTO case_notice_documents (firm_id, tax_case_id, notice_id, source_document_id, linked_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [FIRM_A, CASE_A, noticeId, docA1, USER_A],
    );
    await client.query(`DELETE FROM case_notices WHERE id = $1`, [noticeId]);
    const { rows: remainingDocs } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM case_notice_documents WHERE notice_id = $1`,
      [noticeId],
    );
    expect(remainingDocs[0].n).toBe(0);
  });

  it('isolates case_notices and case_notice_documents by firm and grants CRUD to taxsuite_app', async () => {
    const docA = randomUUID();
    await client.query(
      `INSERT INTO source_documents
         (id, firm_id, tax_case_id, document_type, original_filename, mime_type, file_size_bytes, object_storage_key)
       VALUES ($1, $2, $3, 'OTHER', 'notice-rls.pdf', 'application/pdf', 64, 'firms/a/cases/a/notice-rls.pdf')`,
      [docA, FIRM_A, CASE_A],
    );
    const { rows: created } = await client.query<{ id: string }>(
      `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label)
       VALUES ($1, $2, $3, 'Section 143(2)')
       RETURNING id`,
      [FIRM_A, CLIENT_A, CASE_A],
    );
    const noticeId = created[0].id;
    await client.query(
      `INSERT INTO case_notice_documents (firm_id, tax_case_id, notice_id, source_document_id)
       VALUES ($1, $2, $3, $4)`,
      [FIRM_A, CASE_A, noticeId, docA],
    );

    const { rows: privRows } = await client.query<Record<string, boolean>>(
      `SELECT
         has_table_privilege(current_user, 'case_notices', 'SELECT') AS notices_select,
         has_table_privilege(current_user, 'case_notices', 'INSERT') AS notices_insert,
         has_table_privilege(current_user, 'case_notices', 'UPDATE') AS notices_update,
         has_table_privilege(current_user, 'case_notices', 'DELETE') AS notices_delete,
         has_table_privilege(current_user, 'case_notice_documents', 'SELECT') AS notice_docs_select,
         has_table_privilege(current_user, 'case_notice_documents', 'INSERT') AS notice_docs_insert,
         has_table_privilege(current_user, 'case_notice_documents', 'UPDATE') AS notice_docs_update,
         has_table_privilege(current_user, 'case_notice_documents', 'DELETE') AS notice_docs_delete`,
    );
    expect(privRows[0]).toEqual({
      notices_select: true,
      notices_insert: true,
      notices_update: true,
      notices_delete: true,
      notice_docs_select: true,
      notice_docs_insert: true,
      notice_docs_update: true,
      notice_docs_delete: true,
    });

    await setTenant(client, FIRM_B);
    const firmBCounts = await client.query<{ notices: number; docs: number }>(
      `SELECT
         (SELECT count(*)::int FROM case_notices) AS notices,
         (SELECT count(*)::int FROM case_notice_documents) AS docs`,
    );
    expect(firmBCounts.rows[0]).toEqual({ notices: 0, docs: 0 });

    await expectPgError('42501', () =>
      client.query(
        `INSERT INTO case_notices (firm_id, client_id, tax_case_id, notice_type_label)
         VALUES ($1, $2, $3, 'Intruder')`,
        [FIRM_A, CLIENT_A, CASE_A],
      ),
    );
    await expectPgError('42501', () =>
      client.query(
        `INSERT INTO case_notice_documents (firm_id, tax_case_id, notice_id, source_document_id)
         VALUES ($1, $2, $3, $4)`,
        [FIRM_A, CASE_A, noticeId, docA],
      ),
    );

    await client.query(`SELECT set_config('app.current_firm_id', '', true)`);
    const emptyTenantCounts = await client.query<{ notices: number; docs: number }>(
      `SELECT
         (SELECT count(*)::int FROM case_notices) AS notices,
         (SELECT count(*)::int FROM case_notice_documents) AS docs`,
    );
    expect(emptyTenantCounts.rows[0]).toEqual({ notices: 0, docs: 0 });
    await setTenant(client, FIRM_A);
  });
});
