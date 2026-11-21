-- SVMD TaxSuite - migration 006: database privilege separation
-- Version: 006 | Date: 2026-11-21
--
-- Runtime roles (taxsuite_app, taxsuite_worker) are created by
-- scripts/db-app-role.sql, not here: migrations must not create login roles or
-- hold passwords. This migration reduces their grants to the minimum the
-- application uses and fails if a runtime role owns an application table.
--
-- The migration/owner role retains DDL and writes schema_migrations. Runtime
-- roles receive no INSERT/UPDATE/DELETE on that ledger.

DO $$
DECLARE
  role_name text;
  table_name text;
  protected_table text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      CONTINUE;
    END IF;

    EXECUTE format('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM %I', role_name);
    EXECUTE format('REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
    EXECUTE format('REVOKE CREATE ON SCHEMA public FROM %I', role_name);
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', role_name);

    -- DML only. TRUNCATE, REFERENCES and TRIGGER are never granted.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO %I', role_name);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', role_name);
  END LOOP;

  -- Runtime roles must not own application tables: owners bypass FORCE RLS.
  FOR table_name IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_roles r ON r.oid = c.relowner
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p')
       AND r.rolname IN ('taxsuite_app', 'taxsuite_worker')
  LOOP
    RAISE EXCEPTION
      'Application role owns table public.%: reassign it to the migration role before deploying',
      table_name;
  END LOOP;

  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      CONTINUE;
    END IF;

    -- The migration ledger is migration-role only.
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON schema_migrations FROM %I',
      role_name
    );

    -- Append-only provenance and audit tables: SELECT (granted above) only.
    FOR protected_table IN
      SELECT t
        FROM unnest(ARRAY[
          'audit_events',
          'tax_input_revisions',
          'input_snapshots',
          'extracted_fact_history'
        ]) AS t
       WHERE to_regclass('public.' || t) IS NOT NULL
    LOOP
      EXECUTE format(
        'REVOKE UPDATE, DELETE, TRUNCATE ON %I FROM %I',
        protected_table,
        role_name
      );
      EXECUTE format('GRANT SELECT, INSERT ON %I TO %I', protected_table, role_name);
    END LOOP;

    -- DELETE is granted only where a user-facing workflow removes a row.
    FOREACH protected_table IN ARRAY ARRAY[
      'income_items',
      'deduction_claims',
      'tax_credits',
      'tax_elections',
      'extracted_facts'
    ]
    LOOP
      IF to_regclass('public.' || protected_table) IS NOT NULL THEN
        EXECUTE format('GRANT DELETE ON %I TO %I', protected_table, role_name);
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- Persistent OIDC login attempts. Resolved before a tenant exists, so the table
-- is not under RLS; access is limited to the two runtime roles and rows are
-- single-use and expiring.
CREATE TABLE IF NOT EXISTS login_attempts (
  state_hash    TEXT PRIMARY KEY,
  nonce         TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  return_to     TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_expires ON login_attempts(expires_at);

REVOKE ALL ON login_attempts FROM PUBLIC;

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT SELECT, INSERT, DELETE ON login_attempts TO %I', role_name);
    END IF;
  END LOOP;
END $$;
