# Salary — candidate golden-case register (AY 2026-27)

Status: **16 CANDIDATES, ALL `UNAPPROVED_CANDIDATE`. None is a golden fixture.**
Machine-readable candidates: `docs/statutory/AY2026-27/candidate-fixtures/SAL-C01.json … SAL-C16.json`.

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

