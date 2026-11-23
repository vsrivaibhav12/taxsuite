# Salary — candidate golden-case register (AY 2026-27)

Status: **28 CANDIDATES (C01 to C28), ALL `UNAPPROVED_CANDIDATE`. None is a golden fixture.**
Machine-readable candidates: `docs/statutory/AY2026-27/candidate-fixtures/SAL-C01.json … SAL-C28.json`.

## How these were prepared, and what they are not

- Prepared by an AI assistant on 23 November 2026 with independent exact arithmetic (integer paise). The TaxSuite engine was **not**
  used and no expected value comes from it.
- Every parameter (standard deduction 50,000 / 75,000; entertainment allowance 5,000 and 20%; HRA 50% / 40% / 10%) is
  `DRAFTER_UNVERIFIED` until `B-01`…`B-05` are archived and a CA confirms them. If a CA changes a parameter, the expected values change.
- The inputs are invented and synthetic: no genuine taxpayer data, no real PAN, no real employer.
- They are **not** placed in `packages/qa-fixtures/cases/`: that directory holds ITR-level golden fixtures validated by
  `pnpm validate:fixtures` with a status ladder `DRAFT → ANONYMISED → CA_VERIFIED → APPROVED`. A candidate here may only be promoted into that
  structure by the CA (QA-001A/B/C), after an independent recomputation.
- The reviewer fields of every fixture are `null`/`NOT_REVIEWED`. Nothing is approved automatically (R9).
- **Fixture format `candidate-2` (Phase 9A.3).** Every candidate carries `fixture_format_version: candidate-2`; an authoritative per-employer `employer_category`; `SAL.*` parameter ids listing every parameter used; per-provision verification labels (`DRAFTER_UNVERIFIED`, none upgraded); per-step `provisions[]`, `parameter_ids[]` and verification; and period-based HRA facts (`occupancy_periods[]`). Every expected amount and trace line is byte-identical to the previous version; the step tables below show formula and operands and do not repeat the per-step provisions, which are in the fixture files. Parameters listed in the bullet above are the values the fixtures carry; the entertainment-allowance eligibility mapping is `SAL.EA.ELIGIBLE_EMPLOYER_CATEGORIES` (central and state government; working design P2, CA approval pending).

## Review protocol

1. The CA recomputes each case **from the inputs and the cited provisions**, without looking at the expected column, and records the result in
   `SALARY_CA_DECISION_REGISTER.md` (section "Golden case sign-off").
2. Differences are resolved by correcting the case or the specification, never by editing the CA's figure to match.
3. Only then may a case be copied into the golden-fixture structure with `status: CA_VERIFIED`.
4. A candidate whose legal basis is unverified (see the register `B-` items) cannot be approved until its source is archived.

## Coverage against the brief

| Required category | Candidate(s) |
| --- | --- |
| Basic salary with standard deduction | SAL-C01, SAL-C02, SAL-C03 |
| Salary under multiple employers | SAL-C04 |
| Old-regime standard deduction | SAL-C02, SAL-C04, SAL-C05, SAL-C06, SAL-C08, SAL-C10, SAL-C13 |
| New-regime standard deduction | SAL-C01, SAL-C03, SAL-C07, SAL-C09, SAL-C11, SAL-C12 |
| HRA exemption, old regime | SAL-C05 (non-metro), SAL-C06 (metro) |
| HRA reported in Form 16 but unavailable under the new regime | SAL-C07 |
| Professional tax under both regimes | SAL-C08 (old), SAL-C09 (new) |
| Government employee entertainment allowance | SAL-C10 |
| Perquisites | SAL-C11 (17(2)(iv)); SAL-C14 (unsupported, blocking) |
| Profits in lieu of salary or another supported retirement payment | SAL-C12 (17(3)(i) compensation on termination); SAL-C15 (leave encashment, unsupported, blocking) |
| Other income reported to the employer is not salary | SAL-C13 |
| Missing mandatory fact is never zero | SAL-C16 |
| Overlapping employments, one aggregate standard deduction | SAL-C17 |
| Taxpayer-level HRA across overlapping employments (Q17) | SAL-C18, SAL-C19 |
| Sequential residences (blocked, D-09b) | SAL-C20 |
| HRA without actual rent: owner-occupied, no rent, conflicting evidence (Q20) | SAL-C21, SAL-C22 |
| Period-based HRA for six months | SAL-C23 |
| Ordinary periodic pension | SAL-C24 |
| Arrears and advance salary | SAL-C25 |
| Entertainment allowance: PSU, unknown category, private (Q19) | SAL-C26, SAL-C27, SAL-C28 |

## Summary

| ID | Case | Regime | Expected salary income | Categories |
| --- | --- | --- | --- | --- |
| SAL-C01 | Single employer, new regime: standard deduction | New | 725000.00 | BASIC_SALARY, NEW_REGIME_STANDARD_DEDUCTION |
| SAL-C02 | Single employer, old regime: standard deduction | Old | 750000.00 | BASIC_SALARY, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C03 | New regime: standard deduction limited to the salary | New | 0.00 | BASIC_SALARY, NEW_REGIME_STANDARD_DEDUCTION, BOUNDARY |
| SAL-C04 | Two employers in one previous year (sequential): one standard deduction | Old | 880000.00 | MULTIPLE_EMPLOYERS, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C05 | HRA exemption, old regime, non-metro | Old | 800000.00 | HRA_EXEMPTION, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C06 | HRA exemption, old regime, metro city | Old | 1450000.00 | HRA_EXEMPTION, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C07 | HRA reported in Form 16 but new regime selected | New | 925000.00 | HRA_REPORTED_NEW_REGIME, NEW_REGIME_STANDARD_DEDUCTION, FORM16_RECONCILIATION |
| SAL-C08 | Professional tax, old regime | Old | 647600.00 | PROFESSIONAL_TAX, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C09 | Professional tax, new regime | New | 625000.00 | PROFESSIONAL_TAX, NEW_REGIME_STANDARD_DEDUCTION |
| SAL-C10 | Government employee: entertainment allowance, old regime | Old | 785000.00 | ENTERTAINMENT_ALLOWANCE, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C11 | Perquisite: obligation of the employee paid by the employer | New | 885000.00 | PERQUISITES, NEW_REGIME_STANDARD_DEDUCTION |
| SAL-C12 | Profits in lieu of salary: compensation on termination | New | 825000.00 | PROFITS_IN_LIEU_OF_SALARY, NEW_REGIME_STANDARD_DEDUCTION |
| SAL-C13 | Other income reported to the employer is not salary | Old | 850000.00 | OTHER_INCOME_NOT_SALARY, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C14 | Unsupported material component: specified-security perquisite | New | BLOCKED (no figure) | UNSUPPORTED_BLOCKING, PERQUISITES |
| SAL-C15 | Unsupported exemption: leave encashment on retirement | Old | BLOCKED (no figure) | UNSUPPORTED_BLOCKING, RETIREMENT_BENEFIT |
| SAL-C16 | HRA received, old regime, rent paid not supplied | Old | BLOCKED (no figure) | HRA_EXEMPTION, MISSING_REQUIRED_FACT |
| SAL-C17 | Overlapping employments, no HRA: separate records, one aggregate standard deduction | Old | 750000.00 | MULTIPLE_EMPLOYERS, OVERLAPPING_PERIODS, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C18 | Overlapping employments, both pay HRA, one residence: taxpayer-level aggregate HRA | Old | 660000.00 | HRA_EXEMPTION, OVERLAPPING_PERIODS, MULTIPLE_EMPLOYERS |
| SAL-C19 | Concurrent employments, only one pays HRA: aggregate rule 2A salary | Old | 670000.00 | HRA_EXEMPTION, OVERLAPPING_PERIODS, MULTIPLE_EMPLOYERS |
| SAL-C20 | Two sequential residences in one employment: blocked (D-09b) | Old | BLOCKED (no figure) | HRA_EXEMPTION, SEQUENTIAL_RESIDENCES, UNSUPPORTED_SCOPE |
| SAL-C21 | HRA received but the taxpayer owns the residence: no exemption, full HRA taxable (N-4) | Old | 750000.00 | HRA_EXEMPTION, OWNER_OCCUPIED |
| SAL-C22 | HRA received, no rent paid, Form 16 reports an HRA exemption: taxable with a review warning (N-4) | Old | 550000.00 | HRA_EXEMPTION, EVIDENCE_CONFLICT |
| SAL-C23 | Six-month employment with HRA, metro: period-based HRA, months derived | Old | 300000.00 | HRA_EXEMPTION, PART_YEAR_EMPLOYMENT |
| SAL-C24 | Salary then ordinary periodic pension from the former employer, new regime | New | 315000.00 | PERIODIC_PENSION, MULTIPLE_EMPLOYERS, NEW_REGIME_STANDARD_DEDUCTION |
| SAL-C25 | Salary arrears and advance salary received in the year, new regime; section 89 not computed | New | 675000.00 | ARREARS, ADVANCE_SALARY, NEW_REGIME_STANDARD_DEDUCTION |
| SAL-C26 | Entertainment allowance, PSU employer, old regime: not eligible under the working mapping (Q19) | Old | 730000.00 | ENTERTAINMENT_ALLOWANCE, PSU, OLD_REGIME_STANDARD_DEDUCTION |
| SAL-C27 | Entertainment allowance, employer category unknown, old regime: blocked | Old | BLOCKED (no figure) | ENTERTAINMENT_ALLOWANCE, UNKNOWN_EMPLOYER_CATEGORY, UNSUPPORTED_SCOPE |
| SAL-C28 | Entertainment allowance, private employer, old regime: taxable, no deduction, no block | Old | 670000.00 | ENTERTAINMENT_ALLOWANCE, PRIVATE, OLD_REGIME_STANDARD_DEDUCTION |

## Case detail

Each table lists the independent arithmetic step by step. "Expected trace" lists the line codes the engine would emit (section 12 of the specification). Edge conditions are the points a CA should probe.

### SAL-C01 — Single employer, new regime: standard deduction

Regime: **NEW_REGIME**. Provisions: s.15; s.17(1); s.16(ia); s.115BAC(1A). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C01.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1) | basic + taxable allowances | 500000.00 + 300000.00 | 800000.00 |
| 2 | Standard deduction s.16(ia), new regime | min(gross salary, 75000.00) | min(800000.00, 75000.00) | 75000.00 |
| 3 | Income from salary | gross - standard deduction | 800000.00 - 75000.00 | 725000.00 |

Expected salary income: **725000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Edge conditions:
- Salary well above the cap: the deduction equals the cap (75000.00), not the salary.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C02 — Single employer, old regime: standard deduction

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C02.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1) | basic + taxable allowances | 500000.00 + 300000.00 | 800000.00 |
| 2 | Standard deduction s.16(ia), old regime | min(gross salary, 50000.00) | min(800000.00, 50000.00) | 50000.00 |
| 3 | Income from salary | gross - standard deduction | 800000.00 - 50000.00 | 750000.00 |

Expected salary income: **750000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Edge conditions:
- Identical inputs to SAL-C01; only the regime differs, so the 25000.00 difference is the regime effect.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C03 — New regime: standard deduction limited to the salary

Regime: **NEW_REGIME**. Provisions: s.15; s.17(1); s.16(ia); s.115BAC(1A). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C03.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary | basic | 60000.00 | 60000.00 |
| 2 | Standard deduction | min(gross salary, 75000.00) | min(60000.00, 75000.00) | 60000.00 |
| 3 | Income from salary | gross - standard deduction | 60000.00 - 60000.00 | 0.00 |

Expected salary income: **0.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Edge conditions:
- Salary below the cap: the deduction equals the salary and income is exactly zero, never negative.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C04 — Two employers in one previous year (sequential): one standard deduction

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C04.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary, employer E1 | basic | 420000.00 | 420000.00 |
| 2 | Gross salary, employer E2 | basic | 510000.00 | 510000.00 |
| 3 | Aggregate gross salary | E1 + E2 | 420000.00 + 510000.00 | 930000.00 |
| 4 | Standard deduction, applied once to the aggregate | min(aggregate salary, 50000.00) | min(930000.00, 50000.00) | 50000.00 |
| 5 | Income from salary | aggregate - standard deduction | 930000.00 - 50000.00 | 880000.00 |

Expected salary income: **880000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Expected warnings: `EMPLOYER_STANDARD_DEDUCTION_AGGREGATE_EXCEEDS_CAP`, `EMPLOYER_TAXABLE_SALARY_DIFFERS`.

Edge conditions:
- Each Form 16 shows its own standard deduction; claiming both over-deducts by 50000.00.
- Overlapping (concurrent) employment periods are supported by the revised scope (S-06) but no candidate case covers them yet; this case uses sequential periods.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C05 — HRA exemption, old regime, non-metro

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.10(13A); rule 2A; s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C05.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1) | basic + HRA + taxable allowances | 600000.00 + 240000.00 + 160000.00 | 1000000.00 |
| 2 | HRA limb (a): HRA actually received | HRA received | 240000.00 | 240000.00 |
| 3 | HRA limb (b): 40% of salary (basic) | 40% x basic | 40% x 600000.00 | 240000.00 |
| 4 | HRA limb (c): rent paid in excess of 10% of salary | rent - 10% x basic | 210000.00 - 60000.00 | 150000.00 |
| 5 | Exempt HRA, s.10(13A) read with rule 2A | least of (a), (b), (c), not below zero | min(240000.00, 240000.00, 150000.00) | 150000.00 |
| 6 | Salary after exemptions | gross - exempt HRA | 1000000.00 - 150000.00 | 850000.00 |
| 7 | Standard deduction s.16(ia), old regime | min(salary after exemptions, 50000.00) | min(850000.00, 50000.00) | 50000.00 |
| 8 | Income from salary | salary after exemptions - standard deduction | 850000.00 - 50000.00 | 800000.00 |

Expected salary income: **800000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.EXEMPTION.HRA`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Edge conditions:
- Limb (c) is the least: rent 210000.00 less 10% of salary 60000.00.
- Landlord PAN is required for annual rent above 100000.00 under CBDT guidance not yet archived (CA question Q9).

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C06 — HRA exemption, old regime, metro city

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.10(13A); rule 2A; s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C06.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1) | basic + HRA + taxable allowances | 1200000.00 + 480000.00 + 120000.00 | 1800000.00 |
| 2 | HRA limb (a): HRA actually received | HRA received | 480000.00 | 480000.00 |
| 3 | HRA limb (b): 50% of salary (basic) | 50% x basic | 50% x 1200000.00 | 600000.00 |
| 4 | HRA limb (c): rent paid in excess of 10% of salary | rent - 10% x basic | 420000.00 - 120000.00 | 300000.00 |
| 5 | Exempt HRA, s.10(13A) read with rule 2A | least of (a), (b), (c), not below zero | min(480000.00, 600000.00, 300000.00) | 300000.00 |
| 6 | Salary after exemptions | gross - exempt HRA | 1800000.00 - 300000.00 | 1500000.00 |
| 7 | Standard deduction s.16(ia), old regime | min(salary after exemptions, 50000.00) | min(1500000.00, 50000.00) | 50000.00 |
| 8 | Income from salary | salary after exemptions - standard deduction | 1500000.00 - 50000.00 | 1450000.00 |

Expected salary income: **1450000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.EXEMPTION.HRA`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Edge conditions:
- Metro percentage (50%) applies only to the cities rule 2A lists; the city list must be confirmed (CA question Q8).

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C07 — HRA reported in Form 16 but new regime selected

Regime: **NEW_REGIME**. Provisions: s.15; s.17(1); s.10(13A); rule 2A; s.16(ia); s.115BAC(2)(ii); s.115BAC(1A). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C07.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1) | basic + HRA + taxable allowances | 600000.00 + 240000.00 + 160000.00 | 1000000.00 |
| 2 | Exempt HRA under s.10(13A) | not admissible: s.115BAC(2)(ii) excludes s.10(13A) | regime = NEW_REGIME | 0.00 |
| 3 | Salary after exemptions | gross - exempt HRA | 1000000.00 - 0.00 | 1000000.00 |
| 4 | Standard deduction s.16(ia), new regime | min(salary after exemptions, 75000.00) | min(1000000.00, 75000.00) | 75000.00 |
| 5 | Income from salary | salary after exemptions - standard deduction | 1000000.00 - 75000.00 | 925000.00 |

Expected salary income: **925000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.EXEMPTION.HRA`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Expected warnings: `EMPLOYER_EXEMPTION_NOT_ADMISSIBLE_UNDER_SELECTED_REGIME`.

Edge conditions:
- Employer deducted TDS on the old regime; the taxpayer files under the new regime. The regime is the taxpayer’s, not the employer’s.
- The Form 16 exemption is evidence only and is not applied.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C08 — Professional tax, old regime

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.16(ia); s.16(iii). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C08.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary | basic + taxable allowances | 400000.00 + 300000.00 | 700000.00 |
| 2 | Standard deduction s.16(ia) | min(gross salary, 50000.00) | min(700000.00, 50000.00) | 50000.00 |
| 3 | Tax on employment s.16(iii) | amount actually paid in the previous year | 2400.00 | 2400.00 |
| 4 | Income from salary | gross - standard deduction - tax on employment | 700000.00 - 50000.00 - 2400.00 | 647600.00 |

Expected salary income: **647600.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.PROFESSIONAL_TAX`, `SALARY.INCOME`.

Edge conditions:
- The amount deductible is the tax actually paid; any statutory ceiling on such tax comes from Article 276 and is a CA question (Q10), not a computed cap.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C09 — Professional tax, new regime

Regime: **NEW_REGIME**. Provisions: s.15; s.17(1); s.16(ia); s.16(iii); s.115BAC(2)(ii); s.115BAC(1A). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C09.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary | basic + taxable allowances | 400000.00 + 300000.00 | 700000.00 |
| 2 | Standard deduction s.16(ia) | min(gross salary, 75000.00) | min(700000.00, 75000.00) | 75000.00 |
| 3 | Tax on employment s.16(iii) | not admissible: s.115BAC(2)(ii) excludes s.16 other than s.16(ia) | regime = NEW_REGIME | 0.00 |
| 4 | Income from salary | gross - standard deduction - tax on employment | 700000.00 - 75000.00 - 0.00 | 625000.00 |

Expected salary income: **625000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.PROFESSIONAL_TAX`, `SALARY.INCOME`.

Expected warnings: `PROFESSIONAL_TAX_NOT_DEDUCTIBLE_NEW_REGIME`.

Edge conditions:
- Employers sometimes still print professional tax in Form 16 under the new regime; it is evidence only.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C10 — Government employee: entertainment allowance, old regime

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.16(ii); s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C10.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary (entertainment allowance is part of salary) | basic + allowances + entertainment allowance | 500000.00 + 300000.00 + 40000.00 | 840000.00 |
| 2 | EA limb: fixed amount | cap | 5000.00 | 5000.00 |
| 3 | EA limb: 20% of salary exclusive of allowances and perquisites | 20% x basic | 20% x 500000.00 | 100000.00 |
| 4 | EA limb: allowance actually received | received | 40000.00 | 40000.00 |
| 5 | Deduction s.16(ii) | least of the three limbs | min(5000.00, 100000.00, 40000.00) | 5000.00 |
| 6 | Standard deduction s.16(ia) | min(gross salary, 50000.00) | min(840000.00, 50000.00) | 50000.00 |
| 7 | Income from salary | gross - EA deduction - standard deduction | 840000.00 - 5000.00 - 50000.00 | 785000.00 |

Expected salary income: **785000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.ENTERTAINMENT_ALLOWANCE`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Edge conditions:
- Eligibility is derived from `employer_category` (here the synthetic `CENTRAL_GOVERNMENT`; `STATE_GOVERNMENT` gives the same result). `PSU`, `PRIVATE` and `OTHER` leave the allowance taxable with no s.16(ii) deduction and a warning, and do not block; `UNKNOWN` blocks under the old regime.
- Under the new regime s.16(ii) is not admissible (not computed in this case).

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C11 — Perquisite: obligation of the employee paid by the employer

Regime: **NEW_REGIME**. Provisions: s.15; s.17(1); s.17(2)(iv); s.16(ia); s.115BAC(1A). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C11.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Salary under s.17(1) | basic | 900000.00 | 900000.00 |
| 2 | Perquisite s.17(2)(iv) | amount paid by the employer | 60000.00 | 60000.00 |
| 3 | Gross salary | salary + perquisites | 900000.00 + 60000.00 | 960000.00 |
| 4 | Standard deduction, new regime | min(gross salary, 75000.00) | min(960000.00, 75000.00) | 75000.00 |
| 5 | Income from salary | gross - standard deduction | 960000.00 - 75000.00 | 885000.00 |

Expected salary income: **885000.00**. Expected trace lines: `SALARY.PERQUISITES.17_2`, `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Edge conditions:
- Chosen because its value needs no valuation rule: perquisites valued under rule 3 are deferred.
- Whether the clause letter is (iv) must be confirmed against the archived Act (Q5).

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C12 — Profits in lieu of salary: compensation on termination

Regime: **NEW_REGIME**. Provisions: s.15; s.17(1); s.17(3)(i); s.16(ia); s.115BAC(1A). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C12.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Salary under s.17(1) | basic | 600000.00 | 600000.00 |
| 2 | Profits in lieu of salary s.17(3)(i) | compensation on termination, no exemption claimed | 300000.00 | 300000.00 |
| 3 | Gross salary | salary + profits in lieu | 600000.00 + 300000.00 | 900000.00 |
| 4 | Standard deduction, new regime | min(gross salary, 75000.00) | min(900000.00, 75000.00) | 75000.00 |
| 5 | Income from salary | gross - standard deduction | 900000.00 - 75000.00 | 825000.00 |

Expected salary income: **825000.00**. Expected trace lines: `SALARY.PROFITS_IN_LIEU.17_3`, `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Edge conditions:
- No section 10 exemption is claimed; any exemption for retrenchment or voluntary retirement compensation is deferred.
- Whether the standard deduction cap is tested against s.17(1) salary only or against salary including profits in lieu does not change this result (both exceed 75000.00) but is a CA question (Q4).

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C13 — Other income reported to the employer is not salary

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.16(ia); s.56 (other sources, out of scope here). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C13.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Gross salary | basic | 900000.00 | 900000.00 |
| 2 | Other income reported to the employer | excluded from salary; belongs to the schedule where it arises | 20000.00 | 0.00 |
| 3 | Standard deduction, old regime | min(gross salary, 50000.00) | min(900000.00, 50000.00) | 50000.00 |
| 4 | Income from salary | gross - standard deduction | 900000.00 - 50000.00 | 850000.00 |

Expected salary income: **850000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Expected warnings: `OTHER_INCOME_REPORTED_TO_EMPLOYER_EXCLUDED_FROM_SALARY`.

Edge conditions:
- Form 16 Part B may present such income below the salary total; it must never be summed into salary.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C14 — Unsupported material component: specified-security perquisite

Regime: **NEW_REGIME**. Provisions: s.17(2)(vi); rule 3(8). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C14.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Detect unsupported material component | perquisite clause not in the supported scope | 17(2)(vi) | 0.00 |

Expected outcome: **BLOCKED** — `SALARY_COMPONENT_UNSUPPORTED`; no salary income is reported.

Edge conditions:
- The case must not receive a salary figure that silently omits or zeroes the component.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C15 — Unsupported exemption: leave encashment on retirement

Regime: **OLD_REGIME**. Provisions: s.10(10AA). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C15.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Detect unsupported exemption claim | exemption not in the supported scope | 10(10AA) | 0.00 |

Expected outcome: **BLOCKED** — `SALARY_EXEMPTION_UNSUPPORTED`; no salary income is reported.

Edge conditions:
- An amount reported as exempt in Form 16 is never admitted automatically.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C16 — HRA received, old regime, rent paid not supplied

Regime: **OLD_REGIME**. Provisions: s.10(13A); rule 2A. Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C16.json`).

| Step | Description | Formula | Operands | Result |
| --- | --- | --- | --- | --- |
| 1 | Check required HRA facts | rent paid and city class are mandatory when HRA is received and the old regime is selected | rent_paid_for_period = null | 0.00 |

Expected outcome: **BLOCKED** — `MISSING_REQUIRED_FACT`; no salary income is reported.

Edge conditions:
- The alternative of taxing the whole HRA is a deliberate choice the taxpayer must make, not a default.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

## Candidates added in Phase 9A.4 (SAL-C17 to SAL-C28)

All twelve use invented synthetic facts, are `UNAPPROVED_CANDIDATE`, are outside `packages/qa-fixtures/cases`, and carry their legal assumptions and source blockers in the fixture. Where a result depends on an open decision the alternative is recorded in the fixture (`decision_dependencies`) and is not an expected result.

### SAL-C17 — Overlapping employments, no HRA: separate records, one aggregate standard deduction

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C17.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary, employer E1 | basic + taxable allowances | 400000.00 + 100000.00 | 500000.00 | s.15; s.17(1) |
| 2 | Gross salary, employer E2 | basic | 300000.00 | 300000.00 | s.15; s.17(1) |
| 3 | Aggregate gross salary | E1 + E2 | 500000.00 + 300000.00 | 800000.00 | s.15; s.17(1) |
| 4 | Standard deduction, applied once to the aggregate | min(aggregate salary, 50000.00) | min(800000.00, 50000.00) | 50000.00 | s.16(ia) |
| 5 | Income from salary | aggregate - standard deduction | 800000.00 - 50000.00 | 750000.00 | s.15; s.17(1); s.16(ia) |

Expected salary income: **750000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.
Expected warnings: `EMPLOYMENT_PERIODS_OVERLAP`, `EMPLOYER_STANDARD_DEDUCTION_AGGREGATE_EXCEEDS_CAP`.

Legal assumptions:
- Overlapping employments are supported as separate records with one aggregate standard deduction (scope S-06; working design; Q3).
- The standard deduction cap is tested against the aggregate salary (Q4).

Source blockers: B-01, B-03, Q3.

Edge conditions:
- Each Form 16 shows its own standard deduction; claiming both over-deducts by 50000.00.
- The overlap is a warning, never a block.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C18 — Overlapping employments, both pay HRA, one residence: taxpayer-level aggregate HRA

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.10(13A); rule 2A; s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C18.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary, employer E1 | basic + HRA + taxable allowances | 360000.00 + 90000.00 + 100000.00 | 550000.00 | s.15; s.17(1) |
| 2 | Gross salary, employer E2 | basic + HRA | 240000.00 + 60000.00 | 300000.00 | s.15; s.17(1) |
| 3 | Aggregate gross salary | E1 + E2 | 550000.00 + 300000.00 | 850000.00 | s.15; s.17(1) |
| 4 | HRA limb (a): aggregate HRA received for the residence | sum of HRA received by the employments of residence R1 | 90000.00 + 60000.00 | 150000.00 | s.10(13A); rule 2A |
| 5 | Rule 2A salary: aggregate for the occupation period | sum of basic (DA and commission nil) | 360000.00 + 240000.00 | 600000.00 | s.10(13A); rule 2A |
| 6 | HRA limb (b): 40% of aggregate salary | 40% x aggregate salary | 40% x 600000.00 | 240000.00 | s.10(13A); rule 2A |
| 7 | HRA limb (c): rent paid, counted once, less 10% of aggregate salary | rent - 10% x aggregate salary | 200000.00 - 60000.00 | 140000.00 | s.10(13A); rule 2A |
| 8 | Exempt HRA, s.10(13A) read with rule 2A | least of (a), (b), (c), not below zero | min(150000.00, 240000.00, 140000.00) | 140000.00 | s.10(13A); rule 2A |
| 9 | Salary after exemptions | aggregate gross - exempt HRA | 850000.00 - 140000.00 | 710000.00 | s.10(13A) |
| 10 | Standard deduction s.16(ia), old regime, applied once | min(salary after exemptions, 50000.00) | min(710000.00, 50000.00) | 50000.00 | s.16(ia) |
| 11 | Income from salary | salary after exemptions - standard deduction | 710000.00 - 50000.00 | 660000.00 | s.15; s.17(1); s.10(13A); rule 2A; s.16(ia) |

Expected salary income: **660000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.EXEMPTION.HRA`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.
Expected warnings: `EMPLOYMENT_PERIODS_OVERLAP`.

Legal assumptions:
- Q17 Option A (proposed): HRA received and rule 2A salary are aggregated across the employments of the residence; rent is counted once; no employer-wise rent split.
- Rule 2A salary is basic only here (dearness allowance and commission nil) (Q6).
- Percentages 40% and 10% and the non-metro class are unverified (Q8).

Source blockers: B-01, B-05, Q8, Q17.

Decision dependencies:
- Q17: Result depends on the taxpayer-level aggregate method. A per-employer method would need an employer-wise rent allocation, which this package does not invent.

Edge conditions:
- Rent of 200000.00 is considered once, not once per employer.
- Limb (c) is the least.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C19 — Concurrent employments, only one pays HRA: aggregate rule 2A salary

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.10(13A); rule 2A; s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C19.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary, employer E1 | basic + HRA | 500000.00 + 100000.00 | 600000.00 | s.15; s.17(1) |
| 2 | Gross salary, employer E2 | basic | 200000.00 | 200000.00 | s.15; s.17(1) |
| 3 | Aggregate gross salary | E1 + E2 | 600000.00 + 200000.00 | 800000.00 | s.15; s.17(1) |
| 4 | HRA limb (a): HRA received (E1 only) | sum of HRA received | 100000.00 + 0.00 | 100000.00 | s.10(13A); rule 2A |
| 5 | Rule 2A salary: aggregate of both employments | sum of basic (DA and commission nil) | 500000.00 + 200000.00 | 700000.00 | s.10(13A); rule 2A |
| 6 | HRA limb (b): 40% of aggregate salary | 40% x aggregate salary | 40% x 700000.00 | 280000.00 | s.10(13A); rule 2A |
| 7 | HRA limb (c): rent paid, counted once, less 10% of aggregate salary | rent - 10% x aggregate salary | 150000.00 - 70000.00 | 80000.00 | s.10(13A); rule 2A |
| 8 | Exempt HRA, s.10(13A) read with rule 2A | least of (a), (b), (c), not below zero | min(100000.00, 280000.00, 80000.00) | 80000.00 | s.10(13A); rule 2A |
| 9 | Salary after exemptions | aggregate gross - exempt HRA | 800000.00 - 80000.00 | 720000.00 | s.10(13A) |
| 10 | Standard deduction s.16(ia), old regime, applied once | min(salary after exemptions, 50000.00) | min(720000.00, 50000.00) | 50000.00 | s.16(ia) |
| 11 | Income from salary | salary after exemptions - standard deduction | 720000.00 - 50000.00 | 670000.00 | s.15; s.17(1); s.10(13A); rule 2A; s.16(ia) |

Expected salary income: **670000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.EXEMPTION.HRA`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.
Expected warnings: `EMPLOYMENT_PERIODS_OVERLAP`.

Legal assumptions:
- Q17 Option A (proposed): the rule 2A salary is aggregated across all concurrent employments even where only one pays HRA.
- Rule 2A salary is basic only (Q6). Percentages are unverified (Q8).

Source blockers: B-01, B-05, Q8, Q17.

Decision dependencies:
- Q17: If the CA instead decides that only the salary of the HRA-paying employment counts for rule 2A, limb (c) becomes 150000.00 - 50000.00 = 100000.00, the exempt HRA becomes 100000.00 and the salary income becomes 650000.00. Recorded as an alternative, not as an expected result.

Edge conditions:
- The case separates the two Q17 sub-options: aggregate salary gives 80000.00 exempt, HRA-employer-only salary would give 100000.00.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C20 — Two sequential residences in one employment: blocked (D-09b)

Regime: **OLD_REGIME**. Provisions: s.10(13A); rule 2A. Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C20.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Detect unsupported HRA pattern | more than one residence in one employment is outside the supported scope | residences = [R1, R2] | 0.00 | s.10(13A); rule 2A |

Expected outcome: **BLOCKED** — `HRA_FACTS_INCOMPLETE_OR_UNSUPPORTED`; no salary income is reported.

Legal assumptions:
- Scope D-09b defers sequential residences; the blocker is correct while that deferral stands.
- Q17 proposal: if the CA moves D-09b into scope, each residence-occupation period would be computed separately with its own rent, class and salary for the period; no figure is given here.

Source blockers: B-05, Q8, Q17.

Decision dependencies:
- Q17: Sequential residences are a CA scope decision; this case stays BLOCKED until then.

Edge conditions:
- The case must not receive a salary figure that approximates the HRA exemption.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C21 — HRA received but the taxpayer owns the residence: no exemption, full HRA taxable (N-4)

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.10(13A); rule 2A; s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C21.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1) | basic + HRA + taxable allowances | 600000.00 + 120000.00 + 80000.00 | 800000.00 | s.15; s.17(1) |
| 2 | Exempt HRA, s.10(13A): not admissible because no rent is paid for a residence the taxpayer owns | exemption nil; HRA stays in gross salary | 0.00 | 0.00 | s.10(13A); rule 2A |
| 3 | Salary after exemptions | gross - exempt HRA | 800000.00 - 0.00 | 800000.00 | s.10(13A) |
| 4 | Standard deduction s.16(ia), old regime | min(salary after exemptions, 50000.00) | min(800000.00, 50000.00) | 50000.00 | s.16(ia) |
| 5 | Income from salary | salary after exemptions - standard deduction | 800000.00 - 50000.00 | 750000.00 | s.15; s.17(1); s.10(13A); s.16(ia) |

Expected salary income: **750000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.EXEMPTION.HRA`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.
Expected warnings: `HRA_EXEMPTION_NOT_ADMISSIBLE`.

Legal assumptions:
- N-4 treatment retained: no exemption, full HRA taxable, warning, no automatic block (scope S-05; working design).
- The rule that no rent paid means no exemption rests on s.10(13A) text that is not archived (B-01).

Source blockers: B-01, B-05, Q20.

Decision dependencies:
- Q20: CA to confirm warn-not-block for no actual rent.

Edge conditions:
- The case computes; it does not block.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C22 — HRA received, no rent paid, Form 16 reports an HRA exemption: taxable with a review warning (N-4)

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.10(13A); rule 2A; s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C22.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1) | basic + HRA | 500000.00 + 100000.00 | 600000.00 | s.15; s.17(1) |
| 2 | HRA limb (a): HRA actually received | HRA received | 100000.00 | 100000.00 | s.10(13A); rule 2A |
| 3 | HRA limb (b): 40% of salary (basic) | 40% x basic | 40% x 500000.00 | 200000.00 | s.10(13A); rule 2A |
| 4 | HRA limb (c): rent paid less 10% of salary, not below zero | max(0, rent - 10% x basic) | max(0.00, 0.00 - 50000.00) | 0.00 | s.10(13A); rule 2A |
| 5 | Exempt HRA, s.10(13A) read with rule 2A | least of (a), (b), (c) | min(100000.00, 200000.00, 0.00) | 0.00 | s.10(13A); rule 2A |
| 6 | Salary after exemptions | gross - exempt HRA | 600000.00 - 0.00 | 600000.00 | s.10(13A) |
| 7 | Standard deduction s.16(ia), old regime | min(salary after exemptions, 50000.00) | min(600000.00, 50000.00) | 50000.00 | s.16(ia) |
| 8 | Income from salary | salary after exemptions - standard deduction | 600000.00 - 50000.00 | 550000.00 | s.15; s.17(1); s.10(13A); rule 2A; s.16(ia) |

Expected salary income: **550000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.EXEMPTION.HRA`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.
Expected warnings: `HRA_EXEMPTION_NOT_ADMISSIBLE`, `HRA_EVIDENCE_CONFLICT_REVIEW_REQUIRED`, `EMPLOYER_TAXABLE_SALARY_DIFFERS`.

Legal assumptions:
- N-4 treatment retained: no exemption, HRA taxable, warning, no automatic block; review is required when evidence conflicts.
- Form 16 exemption is evidence, never admitted (scope rule 2).

Source blockers: B-01, B-05, Q20.

Decision dependencies:
- Q20: CA to confirm warn-not-block and the review step for conflicting evidence.

Edge conditions:
- The case computes. The review warning is for a person, not a calculation input.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C23 — Six-month employment with HRA, metro: period-based HRA, months derived

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.10(13A); rule 2A; s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C23.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1) | basic + HRA + taxable allowances | 300000.00 + 60000.00 + 40000.00 | 400000.00 | s.15; s.17(1) |
| 2 | HRA limb (a): HRA actually received | HRA received | 60000.00 | 60000.00 | s.10(13A); rule 2A |
| 3 | HRA limb (b): 50% of salary (basic) for the six months | 50% x basic | 50% x 300000.00 | 150000.00 | s.10(13A); rule 2A |
| 4 | HRA limb (c): rent paid for the six months less 10% of salary | rent - 10% x basic | 80000.00 - 30000.00 | 50000.00 | s.10(13A); rule 2A |
| 5 | Exempt HRA, s.10(13A) read with rule 2A | least of (a), (b), (c) | min(60000.00, 150000.00, 50000.00) | 50000.00 | s.10(13A); rule 2A |
| 6 | Salary after exemptions | gross - exempt HRA | 400000.00 - 50000.00 | 350000.00 | s.10(13A) |
| 7 | Standard deduction s.16(ia), old regime | min(salary after exemptions, 50000.00) | min(350000.00, 50000.00) | 50000.00 | s.16(ia) |
| 8 | Income from salary | salary after exemptions - standard deduction | 350000.00 - 50000.00 | 300000.00 | s.15; s.17(1); s.10(13A); rule 2A; s.16(ia) |

Expected salary income: **300000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.EXEMPTION.HRA`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Legal assumptions:
- S-05 is period-based: six months derived from the dates, no mandatory 12-month condition (working design; Q7).
- No proration is applied: the employment record already covers only the six months, so salary and rent are the six-month figures.
- Percentages and the metro class are unverified (Q8).

Source blockers: B-01, B-05, Q7, Q8.

Edge conditions:
- The standard deduction is not prorated for a part-year employment (cap tested against salary, Q4).
- Limb (c) is the least.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C24 — Salary then ordinary periodic pension from the former employer, new regime

Regime: **NEW_REGIME**. Provisions: s.15; s.17(1); s.16(ia); s.115BAC(1A). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C24.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Salary, employer E1 | basic | 250000.00 | 250000.00 | s.15; s.17(1) |
| 2 | Periodic pension, former employer E2 (taxable as salary; no commutation) | pension received | 140000.00 | 140000.00 | s.15; s.17(1) |
| 3 | Aggregate gross salary | E1 + E2 | 250000.00 + 140000.00 | 390000.00 | s.15; s.17(1) |
| 4 | Standard deduction s.16(ia), new regime, applied once | min(aggregate salary, 75000.00) | min(390000.00, 75000.00) | 75000.00 | s.16(ia); s.115BAC(1A) |
| 5 | Income from salary | aggregate - standard deduction | 390000.00 - 75000.00 | 315000.00 | s.15; s.17(1); s.16(ia); s.115BAC(1A) |

Expected salary income: **315000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.

Legal assumptions:
- Ordinary periodic pension is taxed as salary under s.17(1) (scope S-11; working design; DRAFTER_UNVERIFIED).
- The standard deduction applies once to salary plus pension (Q4). Complex commutation is deferred (D-11).
- The ITR-1 return utility has separate pensioner employer categories; mapping them is not decided here.

Source blockers: B-01, B-02, Q4.

Edge conditions:
- Family pension is a different item (income from other sources, scope U-03) and is not this case.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C25 — Salary arrears and advance salary received in the year, new regime; section 89 not computed

Regime: **NEW_REGIME**. Provisions: s.15; s.17(1); s.16(ia); s.115BAC(1A). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C25.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary under s.17(1), including arrears and advance salary received in the year | basic + arrears + advance salary | 600000.00 + 100000.00 + 50000.00 | 750000.00 | s.15; s.17(1) |
| 2 | Standard deduction s.16(ia), new regime | min(gross salary, 75000.00) | min(750000.00, 75000.00) | 75000.00 | s.16(ia); s.115BAC(1A) |
| 3 | Income from salary | gross - standard deduction | 750000.00 - 75000.00 | 675000.00 | s.15; s.17(1); s.16(ia); s.115BAC(1A) |

Expected salary income: **675000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.
Expected warnings: `SECTION_89_RELIEF_NOT_COMPUTED`.

Legal assumptions:
- Arrears and advance salary received in the year are taxed in the year of receipt as salary (scope S-12; working design; DRAFTER_UNVERIFIED, B-01).
- Relief under section 89 is not computed here (scope D-15) and does not block.

Source blockers: B-01, B-02.

Edge conditions:
- The salary figure is produced; the relief is reported as outstanding.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C26 — Entertainment allowance, PSU employer, old regime: not eligible under the working mapping (Q19)

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.16(ii); s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C26.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary (entertainment allowance is part of salary) | basic + allowances + entertainment allowance | 600000.00 + 150000.00 + 30000.00 | 780000.00 | s.15; s.17(1) |
| 2 | Deduction s.16(ii): employer category not eligible under the working mapping | nil; the allowance stays taxable | 0.00 | 0.00 | s.16(ii) |
| 3 | Standard deduction s.16(ia), old regime | min(gross salary, 50000.00) | min(780000.00, 50000.00) | 50000.00 | s.16(ia) |
| 4 | Income from salary | gross - EA deduction - standard deduction | 780000.00 - 0.00 - 50000.00 | 730000.00 | s.15; s.17(1); s.16(ii); s.16(ia) |

Expected salary income: **730000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.ENTERTAINMENT_ALLOWANCE`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.
Expected warnings: `ENTERTAINMENT_ALLOWANCE_NOT_ALLOWED`.

Legal assumptions:
- The working mapping (P2) treats only CENTRAL_GOVERNMENT and STATE_GOVERNMENT as eligible; PSU is not eligible. This is NOT a settled interpretation (Q19).

Source blockers: B-01, Q6, Q19.

Decision dependencies:
- Q19: If the CA decides PSU employees are eligible, the deduction is min(5000.00, 20% x 600000.00 = 120000.00, 30000.00) = 5000.00 and the salary income becomes 725000.00. Recorded as an alternative, not as an expected result.

Edge conditions:
- The amount changes by 5000.00 if Q19 includes PSU; the case exists to make that visible.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C27 — Entertainment allowance, employer category unknown, old regime: blocked

Regime: **OLD_REGIME**. Provisions: s.16(ii). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C27.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Check employer category for the entertainment allowance | category must be known when an allowance is received under the old regime | employer_category = UNKNOWN | 0.00 | s.16(ii) |

Expected outcome: **BLOCKED** — `EMPLOYER_CATEGORY_UNKNOWN`; no salary income is reported.

Legal assumptions:
- UNKNOWN blocks only when the regime is old and an allowance is received (working design P2).

Source blockers: B-01, Q6, Q19.

Edge conditions:
- Under the new regime the same facts would not block, because s.16(ii) is not available there.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

### SAL-C28 — Entertainment allowance, private employer, old regime: taxable, no deduction, no block

Regime: **OLD_REGIME**. Provisions: s.15; s.17(1); s.16(ii); s.16(ia). Status: **UNAPPROVED_CANDIDATE** (fixture `candidate-fixtures/SAL-C28.json`).

| Step | Description | Formula | Operands | Result | Provisions |
| --- | --- | --- | --- | --- | --- |
| 1 | Gross salary (entertainment allowance is part of salary) | basic + entertainment allowance | 700000.00 + 20000.00 | 720000.00 | s.15; s.17(1) |
| 2 | Deduction s.16(ii): employer category not eligible | nil; the allowance stays taxable | 0.00 | 0.00 | s.16(ii) |
| 3 | Standard deduction s.16(ia), old regime | min(gross salary, 50000.00) | min(720000.00, 50000.00) | 50000.00 | s.16(ia) |
| 4 | Income from salary | gross - EA deduction - standard deduction | 720000.00 - 0.00 - 50000.00 | 670000.00 | s.15; s.17(1); s.16(ii); s.16(ia) |

Expected salary income: **670000.00**. Expected trace lines: `SALARY.GROSS`, `SALARY.ENTERTAINMENT_ALLOWANCE`, `SALARY.STANDARD_DEDUCTION`, `SALARY.INCOME`.
Expected warnings: `ENTERTAINMENT_ALLOWANCE_NOT_ALLOWED`.

Legal assumptions:
- A private employer is not eligible for s.16(ii) (scope S-04; working design; B-01).

Source blockers: B-01, Q6.

Edge conditions:
- The case computes; a taxable-but-non-deductible allowance never blocks.

Reviewer comments: _none yet_. Approval status: **NOT REVIEWED**.

