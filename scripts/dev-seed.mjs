#!/usr/bin/env node
/**
 * Seeds the synthetic development firm used by scripts/dev-auth.mjs.
 *
 *   DEV_SEED_ALLOW=true DATABASE_MIGRATION_URL=postgresql://... node scripts/dev-seed.mjs
 *
 * Safety: refuses NODE_ENV=production, refuses non-loopback databases and
 * requires the explicit DEV_SEED_ALLOW=true opt-in. Idempotent. Contains no
 * client data and no PAN; the demo client is an obvious synthetic record.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { DEFAULT_DEV_ACCOUNTS } from './lib/dev-idp.mjs';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

// Stable synthetic firm id so reseeding targets the same tenant.
const DEV_FIRM_ID = '0f0d0c0b-0000-4000-8000-000000000001';
const DEV_FIRM_NAME = 'SVMD Dev Firm';

function fail(message) {
  console.error(`dev-seed: ${message}`);
  process.exit(1);
}

function assertLoopback(connectionString) {
  const host = new URL(connectionString).hostname;
  if (!LOOPBACK_HOSTS.has(host)) {
    fail(`refusing to seed non-loopback database host "${host}"`);
  }
}

function assertSafeEnvironment() {
  if (process.env.NODE_ENV === 'production') fail('refusing to seed with NODE_ENV=production');
  if (process.env.DEV_SEED_ALLOW !== 'true') fail('set DEV_SEED_ALLOW=true to seed synthetic data');
  if (!process.env.DATABASE_MIGRATION_URL) fail('DATABASE_MIGRATION_URL is required');
  assertLoopback(process.env.DATABASE_MIGRATION_URL);
}

async function upsertUser(client, realm, account) {
  const existing = await client.query(
    'SELECT id FROM app_users WHERE oidc_realm = $1 AND oidc_subject = $2',
    [realm, account.subject],
  );
  if (existing.rows[0]) {
    const id = existing.rows[0].id;
    await client.query(
      `UPDATE app_users
          SET email = $2, full_name = $3, is_active = TRUE, mfa_enabled = $4, updated_at = now()
        WHERE id = $1`,
      [id, account.email, account.name, account.amr.includes('otp')],
    );
    return id;
  }

  const inserted = await client.query(
    `INSERT INTO app_users (email, full_name, oidc_realm, oidc_subject, mfa_enabled)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           oidc_realm = EXCLUDED.oidc_realm,
           oidc_subject = EXCLUDED.oidc_subject,
           is_active = TRUE,
           mfa_enabled = EXCLUDED.mfa_enabled,
           updated_at = now()
     RETURNING id`,
    [account.email, account.name, realm, account.subject, account.amr.includes('otp')],
  );
  return inserted.rows[0].id;
}

async function main() {
  assertSafeEnvironment();
  const realm = (process.env.DEV_IDP_ISSUER ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
  const client = new pg.Client({ connectionString: process.env.DATABASE_MIGRATION_URL });
  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL statement_timeout = 30000');

    // Firm policies are FORCE RLS; declare the tenant before inserting or reading.
    await client.query('SELECT set_config($1, $2, true)', ['app.current_firm_id', DEV_FIRM_ID]);
    await client.query(
      `INSERT INTO firms (id, legal_name, display_name)
       VALUES ($1, $2, $2)
       ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, updated_at = now()`,
      [DEV_FIRM_ID, DEV_FIRM_NAME],
    );

    const userIds = new Map();
    for (const account of DEFAULT_DEV_ACCOUNTS) {
      const userId = await upsertUser(client, realm, account);
      userIds.set(account.key, userId);
      await client.query(
        `INSERT INTO firm_memberships (firm_id, user_id, role_code)
         VALUES ($1, $2, $3)
         ON CONFLICT (firm_id, user_id) DO UPDATE
           SET role_code = EXCLUDED.role_code, is_active = TRUE`,
        [DEV_FIRM_ID, userId, account.role],
      );
    }

    const periods = [
      {
        framework: 'ACT_1961',
        kind: 'FINANCIAL_YEAR',
        code: 'FY2025-26',
        start: '2025-04-01',
        end: '2026-03-31',
        assessment: 'AY 2026-27',
        taxYear: null,
      },
      {
        framework: 'ACT_2025',
        kind: 'TAX_YEAR',
        code: 'TY2026-27',
        start: '2026-04-01',
        end: '2027-03-31',
        assessment: null,
        taxYear: 'TY 2026-27',
      },
    ];
    const periodIds = new Map();
    for (const period of periods) {
      await client.query(
        `INSERT INTO tax_periods
           (framework, period_kind, period_code, period_start, period_end,
            assessment_year_label, tax_year_label, is_open_for_new_cases)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
         ON CONFLICT (period_code) DO NOTHING`,
        [
          period.framework,
          period.kind,
          period.code,
          period.start,
          period.end,
          period.assessment,
          period.taxYear,
        ],
      );
      const { rows } = await client.query('SELECT id FROM tax_periods WHERE period_code = $1', [
        period.code,
      ]);
      periodIds.set(period.code, rows[0].id);
    }

    const clientName = 'Synthetic Dev Client';
    let clientId = (
      await client.query('SELECT id FROM clients WHERE firm_id = $1 AND display_name = $2', [
        DEV_FIRM_ID,
        clientName,
      ])
    ).rows[0]?.id;
    if (!clientId) {
      clientId = randomUUID();
      await client.query(
        `INSERT INTO clients
           (id, firm_id, client_kind, display_name, address_json, created_by)
         VALUES ($1, $2, 'INDIVIDUAL', $3, '{"city":"Synthetic City","state":"Synthetic State"}'::jsonb, $4)`,
        [clientId, DEV_FIRM_ID, clientName, userIds.get('dev-preparer')],
      );
    }

    const casePeriod = 'TY2026-27';
    const taxPeriodId = periodIds.get(casePeriod);
    let caseId = (
      await client.query(
        `SELECT id FROM tax_cases
          WHERE firm_id = $1 AND client_id = $2 AND tax_period_id = $3 AND purpose = 'ORIGINAL'`,
        [DEV_FIRM_ID, clientId, taxPeriodId],
      )
    ).rows[0]?.id;
    if (!caseId) {
      caseId = randomUUID();
      await client.query(
        `INSERT INTO tax_cases
           (id, firm_id, client_id, tax_period_id, purpose, status, case_reference,
            assigned_preparer_id, assigned_reviewer_id, created_by)
         VALUES ($1, $2, $3, $4, 'ORIGINAL', 'DRAFT', 'DEV-0001', $5, $6, $5)`,
        [
          caseId,
          DEV_FIRM_ID,
          clientId,
          taxPeriodId,
          userIds.get('dev-preparer'),
          userIds.get('dev-reviewer'),
        ],
      );
    }

    await client.query('COMMIT');

    console.log(`dev-seed: firm ${DEV_FIRM_ID} (${DEV_FIRM_NAME})`);
    console.log(`dev-seed: OIDC realm ${realm}`);
    console.log(`dev-seed: accounts ${DEFAULT_DEV_ACCOUNTS.map((a) => a.key).join(', ')}`);
    console.log(`dev-seed: periods ${[...periodIds.keys()].join(', ')}`);
    console.log(`dev-seed: demo client ${clientId}, demo case ${caseId} (${casePeriod})`);
    console.log('dev-seed: synthetic data only; safe to rerun.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
