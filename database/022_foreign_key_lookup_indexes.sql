-- Lookup indexes for case-, document- and package-scoped reads that had no supporting index.
-- Index-only change: no data, constraint or privilege changes.
CREATE INDEX IF NOT EXISTS idx_case_tasks_case ON case_tasks(tax_case_id);
CREATE INDEX IF NOT EXISTS idx_accounting_imports_case ON accounting_imports(tax_case_id);
CREATE INDEX IF NOT EXISTS idx_reconciliation_runs_case ON reconciliation_runs(tax_case_id);
CREATE INDEX IF NOT EXISTS idx_extraction_runs_document
  ON document_extraction_runs(source_document_id);
CREATE INDEX IF NOT EXISTS idx_return_validation_runs_package
  ON return_validation_runs(return_package_id);
CREATE INDEX IF NOT EXISTS idx_tax_cases_preparer
  ON tax_cases(assigned_preparer_id) WHERE assigned_preparer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tax_cases_reviewer
  ON tax_cases(assigned_reviewer_id) WHERE assigned_reviewer_id IS NOT NULL;
