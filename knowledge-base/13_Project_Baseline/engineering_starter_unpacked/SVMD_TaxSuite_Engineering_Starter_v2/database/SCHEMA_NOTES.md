# PostgreSQL schema notes

`001_initial_schema.sql` is a baseline migration with 34 core tables.

## Entity groups

- Identity and tenancy: `firms`, `app_users`, `firm_memberships`.
- Taxpayer/case: `clients`, `taxpayer_profiles`, `tax_periods`, `tax_cases`.
- Evidence: `source_documents`, `document_extraction_runs`, `extracted_facts`, `tax_facts`.
- Tax inputs: `income_items`, `capital_transactions`, `deduction_claims`, `tax_credits`, `loss_balances`, `tax_elections`.
- Accounting and reconciliation: `accounting_imports`, `reconciliation_runs`, `reconciliation_items`.
- Rules and return compatibility: `rule_releases`, `rule_parameters`, `rule_sources`, `form_schema_releases`, `adapter_releases`.
- Computation/filing: `calculation_runs`, `calculation_lines`, `return_packages`, `return_validation_runs`, `return_approvals`, `filing_records`.
- Operations: `background_jobs`, `case_tasks`, `audit_events`.

## Review before a production migration

1. Decide whether to use row-level security in addition to application-level firm scoping.
2. Review whether every child table needs a denormalised `firm_id` for stronger database isolation/query performance.
3. Add retention/archive policy and indexes only after actual query patterns are measured.
4. Review encrypted identifier handling, key rotation and operational break-glass access.
5. Confirm whether client entities need multiple PAN/TAN/GST registrations and representative relationships rather than a single profile field.
6. Add migration/down-migration and seed strategy for global tax periods, rule releases and schema releases.

Foreign-currency income is stored with INR-normalized headline values plus typed original-currency amount, rate, rate date, rate source and legal conversion reference. The effective-dated rule release governs which rate methodology is valid for a particular income item. Source-document deduplication is a partial unique index over active records, so rejected/failed/archived files can be uploaded again. Typed mutable tax inputs and reconciliation items carry `updated_at` metadata for concurrency tokens.

The migration has been statically reviewed and its key constraints inspected, but it has not been executed against a live PostgreSQL instance in this environment. Run it against a disposable PostgreSQL database and perform a schema review before using it in any shared environment.
