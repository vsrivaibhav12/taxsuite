-- SVMD TaxSuite - migration 015: capital transactions and loss balances concurrency, provenance, and delete grants
-- Version: 015 | Date: 2026-11-25
--
-- Brings capital_transactions and loss_balances in line with income_items,
-- deduction_claims, tax_credits, and tax_elections:
--   * adds optimistic-concurrency version, source_reference, created_by, updated_by;
--   * allows CAPITAL_TRANSACTION and LOSS_BALANCE in tax_input_revisions;
--   * grants DELETE on capital_transactions and loss_balances to runtime roles.

ALTER TABLE capital_transactions
  ADD COLUMN IF NOT EXISTS source_reference TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES app_users(id),
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES app_users(id);

ALTER TABLE loss_balances
  ADD COLUMN IF NOT EXISTS source_reference TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES app_users(id),
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES app_users(id);

ALTER TABLE tax_input_revisions
  DROP CONSTRAINT IF EXISTS tax_input_revisions_entity_type_check;

ALTER TABLE tax_input_revisions
  ADD CONSTRAINT tax_input_revisions_entity_type_check
  CHECK (entity_type IN (
    'INCOME_ITEM','DEDUCTION_CLAIM','TAX_CREDIT','TAX_ELECTION',
    'TAX_FACT','EXTRACTED_FACT','SOURCE_DOCUMENT','INPUT_SNAPSHOT',
    'RECONCILIATION_RUN','RECONCILIATION_ITEM',
    'CAPITAL_TRANSACTION','LOSS_BALANCE'
  ));

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('GRANT DELETE ON capital_transactions TO %I', role_name);
      EXECUTE format('GRANT DELETE ON loss_balances TO %I', role_name);
    END IF;
  END LOOP;
END $$;
