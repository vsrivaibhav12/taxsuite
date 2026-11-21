# Calculators and reference tables

## Official calculator

The Income Tax Department publishes an online income tax calculator and user manual. The current manual describes basic/advanced calculator paths and support for old-Act assessment-year and new-Act tax-year selection. Use this as a comparison aid for controlled test fixtures, not as primary tax law.

## Independent implementation requirements

- Derive every rate/threshold/deduction/limit from effective-dated rules with a legal source reference.
- Model different person categories, residency, regime, income type, special rates, surcharge, marginal relief, cess, rebates, deductions, exemptions, TDS/TCS/advance tax and interest separately.
- Store tax-rate schedules as data, not UI code; preserve full effective date and legal source.
- Create boundary tests one rupee below, at, and one rupee above every relevant threshold.
- For any change in rate slab, rebate, surcharge or special rate, add test fixtures for marginal relief and interactions.
- Compare a representative subset with the official calculator and at least one CA-verified manual computation; reconcile differences rather than assuming either is correct.

## TDS / TCS utility ecosystem

Protean's current RPU/FVU page snapshot states RPU 1.2 and FVU 1.2 for Tax Year 2026-27 onward, while older financial years use different legacy utility releases. Reconfirm the live versions when downloading. Preserve the relevant FY/TY boundary; do not apply new RPU/FVU to legacy FY formats.

## Other reference tables

Official threshold limits, tax rates, deductions, tax-free income, salary allowances, set-off and carry-forward tables are useful discovery/QA aids. Their own disclaimers direct users to verify against Acts/Rules/notifications. Do not copy informational pages straight into production logic.
