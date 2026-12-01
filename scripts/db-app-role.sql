-- Runtime roles for SVMD TaxSuite.
-- The migration/owner role must never serve application traffic: table owners
-- and superusers bypass RLS even with FORCE ROW LEVEL SECURITY.
--
-- Grants are deliberately narrower than the migration role:
--   * no TRUNCATE, REFERENCES or TRIGGER anywhere;
--   * no write access to schema_migrations or append-only provenance tables;
--   * DELETE only on rows a user-facing workflow removes.
DO $$
DECLARE
  role_name text;
  table_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS',
        role_name,
        current_setting('taxsuite.' || role_name || '_password')
      );
    END IF;

    EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), role_name);
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', role_name);
    EXECUTE format('REVOKE CREATE ON SCHEMA public FROM %I', role_name);
    EXECUTE format('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM %I', role_name);
    EXECUTE format('REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO %I', role_name);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', role_name);

    -- Future objects created by the migration role inherit the same DML-only grant.
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO %I',
      role_name
    );
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I',
      role_name
    );

    IF to_regclass('public.schema_migrations') IS NOT NULL THEN
      EXECUTE format(
        'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON schema_migrations FROM %I',
        role_name
      );
    END IF;

    FOR table_name IN
      SELECT t
        FROM unnest(ARRAY[
          'audit_events',
          'tax_input_revisions',
          'input_snapshots',
          'extracted_fact_history',
          'accounting_import_ledgers'
        ]) AS t
       WHERE to_regclass('public.' || t) IS NOT NULL
    LOOP
      EXECUTE format(
        'REVOKE UPDATE, DELETE, TRUNCATE ON %I FROM %I',
        table_name,
        role_name
      );
      EXECUTE format('GRANT SELECT, INSERT ON %I TO %I', table_name, role_name);
    END LOOP;

    FOR table_name IN
      SELECT t
        FROM unnest(ARRAY[
          'income_items',
          'capital_transactions',
          'deduction_claims',
          'tax_credits',
          'loss_balances',
          'tax_elections',
          'extracted_facts',
          'case_notices',
          'case_notice_documents',
          'firm_partners',
          'firm_partner_links',
          'billing_engagements',
          'udin_entries'
        ]) AS t
       WHERE to_regclass('public.' || t) IS NOT NULL
    LOOP
      EXECUTE format('GRANT DELETE ON %I TO %I', table_name, role_name);
    END LOOP;

    IF to_regclass('public.login_attempts') IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT, DELETE ON login_attempts TO %I', role_name);
    END IF;

    -- Migration 003 grants these only when taxsuite_app already exists at migration time. A fresh
    -- database migrates first and creates the roles afterwards, so the grants are restated here;
    -- without them every session lookup fails with "permission denied for function".
    IF role_name = 'taxsuite_app' THEN
      IF to_regprocedure('app_user_active_memberships(uuid)') IS NOT NULL THEN
        GRANT EXECUTE ON FUNCTION app_user_active_memberships(uuid) TO taxsuite_app;
      END IF;
      IF to_regprocedure('app_session_by_token_hash(text)') IS NOT NULL THEN
        GRANT EXECUTE ON FUNCTION app_session_by_token_hash(text) TO taxsuite_app;
      END IF;
      IF to_regclass('public.user_sessions') IS NOT NULL THEN
        GRANT DELETE ON user_sessions TO taxsuite_app;
      END IF;
    END IF;

    EXECUTE format('ALTER ROLE %I SET search_path = public', role_name);
  END LOOP;
END $$;
