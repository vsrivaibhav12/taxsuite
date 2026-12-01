-- SVMD TaxSuite - migration 028: explicit runtime-role grants for tables created after 006
-- Version: 028 | Date: 2026-11-30
--
-- Migrations 007, 011 and 026 created tables without the explicit DML grant that 014-023 carry.
-- A bootstrapped database inherits the grant through ALTER DEFAULT PRIVILEGES in
-- scripts/db-app-role.sql, but a database whose runtime roles were bootstrapped by a different
-- owner role, or restored from a dump, does not. This migration restates the grant. It is
-- idempotent and DML-only: no DELETE, TRUNCATE, REFERENCES or TRIGGER.

DO $$
DECLARE
  role_name text;
  target_table text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      CONTINUE;
    END IF;

    FOREACH target_table IN ARRAY ARRAY[
      'calculation_approvals',
      'taxpayer_identities',
      'portal_fetch_runs',
      'portal_fetch_artifacts'
    ]
    LOOP
      IF to_regclass('public.' || target_table) IS NOT NULL THEN
        EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO %I', target_table, role_name);
      END IF;
    END LOOP;
  END LOOP;
END $$;
