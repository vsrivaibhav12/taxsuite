# Validation report response — Engineering Starter Pack v2

**Date:** 14 November 2026
**Baseline:** SVMD TaxSuite Engineering Starter Pack v1.0

## Accepted changes

1. Foreign-currency income now retains original currency code and gross amount, INR conversion rate, conversion date, source and legal conversion reference. Headline income amounts remain normalized INR. The approved effective-dated rule release governs the permissible conversion method; the application does not hard-code one bank/rate source globally.
2. Added `updated_at` columns and timestamp triggers to `capital_transactions`, `tax_credits` and `tax_elections`. Reconciliation items also carry `updated_at`, `version` and `resolution_note` for reviewer resolution concurrency.
3. Replaced the source-document table-wide uniqueness rule with a partial unique index over active documents. Rejected, failed and archived records no longer block a re-upload of identical bytes.
4. Added typed API resources for income items, capital transactions, deductions, tax credits, losses and elections.
5. Added reconciliation run retrieval, item listing and reviewer-resolution endpoints.
6. Replaced the free-form calculation output schema with a typed `TaxComputationOutput` contract and reusable trace/warning schemas.
7. Closed the API framework decision in favour of NestJS with the Express adapter, consistent with ADR-014.
8. Moved the initial golden fixtures into the Wave 0 acceptance criteria.
9. Froze the proposed initial filing sequence as AY 2026-27 under the 1961 Act (ITR-1 and ITR-2 first), then ITR-4 followed by ITR-3, subject to CA approval of eligibility and the exact official form/schema releases.

## Backlog audit clarification

The v1 workbook contains **two** 21-story-point tickets, not three: `TAX-004` and `ERI-002`. It also contains multiple 13-point tickets. V2 splits the 13+ point items into smaller vertical slices and adds explicit follow-on PGBP / ITR-4 / ITR-3 work. No ticket in the revised backlog exceeds 8 story points.

## Validation still required before production

- Execute the PostgreSQL migration against a disposable PostgreSQL instance and test all constraints/triggers.
- Run generated TypeScript client/domain type checks and backend contract tests.
- Validate the OpenAPI 3.1 contract with the team's chosen validator/code generator.
- CA reviewer to confirm AY 2026-27 ITR-1 / ITR-2 scope, eligibility and pinned official release bundle.
- Verify the FX conversion method/provision for each supported foreign-income category against the applicable Act/Rules and approved legal sources.
- Keep ERI submission disabled until current written specifications, sandbox access and authorisation are obtained.
