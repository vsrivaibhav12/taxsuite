# Tax calculation and domain modelling standards

## Domain model boundaries

- **Taxpayer profile:** person type, PAN/TAN, residency, status, demographics required for law, addresses and identifiers. PII minimisation decisions remain a separate product/security responsibility.
- **Tax case:** taxpayer + tax period + legal framework + return type + filing status.
- **Source document:** original immutable file, SHA-256, uploader, timestamps, classification, page-level evidence, extraction run and review status.
- **Tax facts:** confirmed normalized facts with provenance, source/evidence, confirmation identity and correction history.
- **Income schedules:** first-class typed items; do not store all income as a generic JSON blob.
- **Calculation run:** immutable input hash, output hash, engine version, rule release, trace and status.
- **Return package:** immutable JSON payload, schema/form adapter release, validation report, payload hash and approval state.
- **Filing record:** manual/authorised submission event, portal acknowledgement, verification, refund/processing status and evidence.

## Numeric rules

- Input/output monetary values: canonical decimal strings in JSON/API.
- DB: `NUMERIC` fixed precision (use the precision defined in approved schema).
- Never use binary floating point for money, rates or intermediate tax calculation.
- Each calculation declares rounding mode and stage; preserve unrounded intermediate values when law/utility requires it.
- Conversion from foreign currency preserves original amount, original currency, conversion rate, rate source, date, basis (e.g. SBI TT buying rate where applicable), INR amount, precision and legal rule reference.
- Do not hardcode SBI rate handling without verifying the applicable Rule 115 or new-Act equivalent and the specific type of income/transaction.

## Purity and traceability

Tax calculation package must accept a fully formed input object and return an output object; no database/network/current-time access. Inputs include relevant period, person category, regime/elections, residency, itemized schedules, loss balances, tax credits, rule release ID and data-quality flags. Output includes income by head, aggregation, deductions, losses, tax by rate bucket, rebate, surcharge, marginal relief, cess, interest, credits, net payable/refund, warnings, errors and trace.

## Rule design

Avoid a giant `calculateTax()` method. Build composable pure functions with exact inputs/outputs and tests. Keep each rule in a named function/data record. Tax heads and ITR schedules are distinct:
- Salary engine calculates salary/perquisites/exemptions under applicable law.
- House-property engine calculates each property and aggregate set-off.
- PGBP engine distinguishes regular books, presumptive cases, depreciation and statutory disallowances.
- Capital-gains engine distinguishes asset class, holding period, transfer date, acquisition date/cost, grandfathering, indexation, special rates and transaction-specific rules.
- Other-sources engine handles interest/dividends and specialised categories separately.
- Loss engine handles head-wise/inter-head/inter-year set-off and carry-forward.
- Deduction/exemption engine evaluates eligibility and limits as of the relevant period.
- Tax engine applies applicable regime, rates, rebates, surcharge, marginal relief, cess, interest and credits.

Never release a module merely because a sample output looks right. Require source-cited edge cases and boundary tests.
