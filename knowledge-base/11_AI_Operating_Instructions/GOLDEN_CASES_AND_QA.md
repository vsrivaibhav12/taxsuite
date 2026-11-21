# Golden case and QA protocol

## First fixture set

Collect 25–30 anonymised historical ITR cases early in Wave 0. The initial set should prioritize the first supported return types and common income combinations. Use only records that SVMD is authorised to use; remove direct identifiers, bank account numbers, contact details and irrelevant personal data. Preserve enough source lineage to reproduce the CA-approved computation.

## Suggested coverage mix

- ITR-1: salary, one/two house-property cases where eligible, bank interest, dividend, tax regime comparison and tax credits.
- ITR-2: multiple house properties, listed equity/MF capital gains, section 112A cases, other capital gains, set-off/carry-forward, foreign assets/income where in scope.
- Later ITR-3: regular business/profession, depreciation blocks, statutory disallowances, partner remuneration/interest, Tally-imported P&L/BS, capital gains plus business income.
- Later ITR-4: eligible presumptive business/profession cases, turnover/receipt thresholds and audit/eligibility boundaries.

## Every golden fixture must include

1. Anonymised input set and source document references.
2. Tax period and law framework.
3. Assessee classification and ITR type.
4. Rule release / schema release / validation release.
5. CA-approved expected computation and explanation.
6. Expected ITR JSON (or expected normalized schedule tree) and validation outcome.
7. Hashes for all fixture inputs and output.
8. Reviewer and review date.

## Test pyramid

- Unit: every pure tax rule, rounding boundary, threshold and eligibility condition.
- Property-based: invariants (e.g. exact decimal conservation, nonnegative/valid ranges where applicable, deterministic identical inputs).
- Golden regression: output equals the CA-approved expected result for each pinned rule release.
- Schema: AJV against exact official JSON schema.
- Cross-field validation: all published validation rules supported by deterministic tests.
- Integration: DB transactions, job queue idempotency, object storage, permissions and audit events.
- End-to-end: upload → extract → confirm → compute → generate JSON → validate → approve → export.

## Release blocker conditions

- Unresolved legal source or interpretation.
- No reviewer-approved expected result for a changed computation.
- Official schema/validation version not pinned.
- JSON schema validation fails.
- Approval hash does not match final payload hash.
- Cross-firm access or audit integrity test fails.
- Unresolved critical reconciliation exceptions without explicit override/reviewer approval.
