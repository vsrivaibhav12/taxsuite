-- SVMD TaxSuite - migration 023: accounting books import (Tally trial balance)
-- Version: 023 | Date: 2026-11-28
--
-- Stores a period-bound trial balance snapshot per case as a proposal that a preparer confirms (R12),
-- its ledgers (immutable once written), and the per-client ledger classification that carries to the
-- next year. Workflow and accounting tie-outs only: no tax is computed from these tables.

ALTER TABLE accounting_imports
  ADD COLUMN source_kind TEXT CHECK (source_kind IN ('FILE_JSON', 'FILE_CSV', 'CONNECTOR')),
  ADD COLUMN company_name TEXT,
  ADD COLUMN confirmed_by UUID REFERENCES app_users(id),
  ADD COLUMN confirmed_at TIMESTAMPTZ,
  ADD CONSTRAINT accounting_imports_id_case_key UNIQUE (id, tax_case_id),
  ADD CONSTRAINT accounting_imports_confirmation_pair
    CHECK ((confirmed_by IS NULL) = (confirmed_at IS NULL));

-- The same snapshot is imported at most once per case.
CREATE UNIQUE INDEX idx_accounting_imports_case_snapshot
  ON accounting_imports(tax_case_id, snapshot_sha256) WHERE snapshot_sha256 IS NOT NULL;

CREATE TABLE accounting_import_ledgers (
  firm_id UUID NOT NULL REFERENCES firms(id),
  tax_case_id UUID NOT NULL,
  import_id UUID NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  ledger_name TEXT NOT NULL CHECK (length(btrim(ledger_name)) BETWEEN 1 AND 200),
  tally_group TEXT NOT NULL CHECK (length(btrim(tally_group)) BETWEEN 1 AND 200),
  primary_group TEXT NOT NULL CHECK (length(btrim(primary_group)) BETWEEN 1 AND 200),
  opening_amount NUMERIC(18, 2) NOT NULL CHECK (opening_amount >= 0),
  opening_side TEXT NOT NULL CHECK (opening_side IN ('DR', 'CR')),
  debit_amount NUMERIC(18, 2) NOT NULL CHECK (debit_amount >= 0),
  credit_amount NUMERIC(18, 2) NOT NULL CHECK (credit_amount >= 0),
  closing_amount NUMERIC(18, 2) NOT NULL CHECK (closing_amount >= 0),
  closing_side TEXT NOT NULL CHECK (closing_side IN ('DR', 'CR')),
  PRIMARY KEY (import_id, position),
  FOREIGN KEY (import_id, tax_case_id)
    REFERENCES accounting_imports(id, tax_case_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_accounting_import_ledgers_name
  ON accounting_import_ledgers(import_id, lower(ledger_name));
CREATE INDEX idx_accounting_import_ledgers_firm_case
  ON accounting_import_ledgers(firm_id, tax_case_id);

CREATE TABLE ledger_mappings (
  firm_id UUID NOT NULL REFERENCES firms(id),
  client_id UUID NOT NULL,
  ledger_name TEXT NOT NULL CHECK (length(btrim(ledger_name)) BETWEEN 1 AND 200),
  ledger_key TEXT GENERATED ALWAYS AS (lower(btrim(ledger_name))) STORED,
  books_line TEXT NOT NULL CHECK (books_line IN (
    'TURNOVER', 'OTHER_INCOME', 'PURCHASES', 'DIRECT_EXPENSES', 'INDIRECT_EXPENSES',
    'DEPRECIATION', 'CAPITAL', 'LOANS', 'CURRENT_LIABILITIES', 'FIXED_ASSETS', 'INVESTMENTS',
    'CURRENT_ASSETS', 'NOT_APPLICABLE'
  )),
  updated_by UUID REFERENCES app_users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (firm_id, client_id, ledger_key),
  FOREIGN KEY (firm_id, client_id) REFERENCES clients(firm_id, id)
);

ALTER TABLE accounting_import_ledgers ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_import_ledgers FORCE ROW LEVEL SECURITY;
CREATE POLICY accounting_import_ledgers_tenant ON accounting_import_ledgers
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

ALTER TABLE ledger_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY ledger_mappings_tenant ON ledger_mappings
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['taxsuite_app', 'taxsuite_worker']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      -- Ledgers are an immutable snapshot: insert and read only.
      EXECUTE format('GRANT SELECT, INSERT ON accounting_import_ledgers TO %I', role_name);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON ledger_mappings TO %I', role_name);
    END IF;
  END LOOP;
END $$;
