# Salary computation specification — AY 2026-27 (Income-tax Act, 1961)

Status: **DRAFT FOR CA REVIEW. Specification only; no computation code is written or changed by this document.**
Prepared 23 November 2026. Legal basis labels (`VERIFIED_ARCHIVED`, `DRAFTER_UNVERIFIED`) are defined in
`SALARY_LEGAL_SOURCE_REGISTER.md`. Every figure and rule marked `DRAFTER_UNVERIFIED` is a proposal for the CA to
confirm or replace; none may be released until its source is archived (R1, R2, R4, R7).

**Revision (Phase 9A.3).** Revised to the reviewed P1 to P6 design and the Q16 scope recommendations: employer-level category
(section 3.2), period-based HRA facts (3.3), overlapping employments (6.3), taxable-by-default treatment and the revised blocker
table (section 9), and the withdrawal of the AY 2026-27 perquisite-threshold blocker (5.3). These are working design for CA review;
no CA approval is recorded and the approval fields in `SALARY_CA_DECISION_REGISTER.md` remain blank.

Companion documents: `SALARY_REGIME_COMPARISON.md`, `SALARY_SUPPORTED_SCOPE.md`,
`SALARY_GOLDEN_CASE_REGISTER.md`, `SALARY_CA_DECISION_REGISTER.md`, `PROPOSED_SALARY_RELEASE_MANIFEST.yml`.

## 1. What exists today and what this specification changes

| Existing artefact | Behaviour | Relationship to this specification |
| --- | --- | --- |
| `packages/tax-engine/src/computation/salary.ts` (`computeSalaryIncome`) | Synthetic engineering release only. Sums `taxableAmount` of salary income items; applies `SALARY.STANDARD_DEDUCTION.<regime>` and `SALARY.PROFESSIONAL_TAX_CAP` parameters; blocks on any exempt amount, on record-only exemption claims, and on more than one employer. | The synthetic release stays untouched. Phase 9B would add a separate statutory release and per-employer inputs. The existing blockers (`SALARY_EXEMPTION_UNSUPPORTED`, `MULTIPLE_EMPLOYERS_UNSUPPORTED`) show the intended fail-closed behaviour and are kept as the default for anything unsupported. |
| Salary schedule (`apps/web/src/components/salary-schedule.tsx`, `salary-schemas.ts`) | Stores one income item per employer: employer name, gross amount, optional professional tax, record-only exemption claims (`RECORD_ONLY`/`NOT_COMPUTED`), source document and reference. Exempt amount fixed at `0.00`. | It cannot yet carry the inputs below (components, period, HRA facts, perquisites). Section 3 defines the additional inputs. Nothing is changed here. |
| Form 16 parser (`packages/document-ingestion/src/form16-pdf.ts`) | Reads one **synthetic** text layout and proposes: `EMPLOYER_NAME`, `EMPLOYER_TAN`, `EMPLOYEE_NAME`, `ASSESSMENT_YEAR`, `SALARY_GROSS`, `SALARY_EXEMPT_ALLOWANCES`, `SALARY_TAXABLE`, `TDS_DEDUCTED`, `TDS_DEDUCTOR`, `SALARY_PERQUISITES`. Facts are proposals with page, snippet and confidence (R12). | It is evidence input only. **It is not claimed to read any official Form 16 layout**: none has been verified against a genuine authorised sample (`B-09`). |
| Rule release envelope (`packages/tax-rules`) | Hash-locked, effective-dated, CA-approved parameter bundle; only `APPROVED`/`RELEASED` bundles are computable. | Section 11 maps this specification onto it. The proposed manifest is **not** placed in `packages/tax-rules/releases/` (everything there is validated as a live release). |

## 2. Principles

1. **Independent computation.** The engine derives salary income from underlying facts. Form 16 values are evidence and
   reconciliation inputs, never the answer. Where the facts needed for an admissible amount are missing, the engine
   blocks; it does not fall back to the employer's number.
2. **No silent zero.** A missing mandatory fact is `null`, never `0.00`. `0.00` is accepted only when recorded as a
   value. Money is a decimal string at boundaries and `decimal.js` internally (R6); no floating point.
3. **Fail closed.** An unsupported material component blocks with a stable code; no apparently complete salary figure is
   produced when such a component is present.
4. **Regime is the taxpayer's.** The final return regime is a taxpayer input. The regime used by an employer for TDS is
   recorded only as evidence.
5. **Trace everything (R8).** Each computed line carries inputs, formula, regime, legal provision, rule parameter code and
   source fact ids.
6. **No statutory value in code.** Percentages, caps and lists are release parameters with citations, never literals.

## 3. Inputs

Types: `Money` = decimal string with at most two decimals, non-negative unless stated; `Date` = ISO date; `Enum` as listed.
"Required" means the engine blocks (`MISSING_REQUIRED_FACT`) when the fact is absent while the rule that needs it is in force.

### 3.1 Case-level inputs

| Field | Type | Required | Provision / reason | Notes |
| --- | --- | --- | --- | --- |
| `assessmentYear` | Enum `AY2026-27` | yes | framework routing (R3) | Any other year routes elsewhere. |
| `previousYear` | Date range 2025-04-01…2026-03-31 | yes | s.3 (previous year) | Employment periods are tested against it. |
| `selectedRegime` | Enum `OLD_REGIME` \| `NEW_REGIME` | yes | s.115BAC(1A), (6) | The taxpayer's final choice. Never defaulted from Form 16. Existing election `REGIME_PREFERENCE` is the carrier; its use as the final-return regime is CA question Q12. |
| `employers[]` | list, ≥1 to compute | yes | s.15, s.17 | Section 3.2. More than one is supported (section 6.3). |
| `hraFacts` | object | when HRA is received and `OLD_REGIME` | s.10(13A), rule 2A | Section 3.3. |

There is **no case-level government flag**. The employer's category is held once, per employer, in `employerCategory` (3.2); it is the
only authoritative representation (P1).

### 3.2 Per-employer inputs (one `SalaryEmployment` per employer per previous year)

| Field | Type | Required | Provision | Notes |
| --- | --- | --- | --- | --- |
| `employerRef` | stable id | yes | — | Identity of the employment within the case; survives edits. |
| `employerName` | text | yes | — | Evidence/identity. |
| `employerTan` | text (TAN shape) | no | s.192 | Used to match Form 16 and 26AS; never as law. |
| `periodFrom`, `periodTo` | Date | yes | s.15; previous-year bounds | Within the previous year. Overlap handling in 6.3. |
| `employerCategory` | Enum `CENTRAL_GOVERNMENT` \| `STATE_GOVERNMENT` \| `PSU` \| `PRIVATE` \| `OTHER` \| `UNKNOWN` | yes (explicit; never defaulted) | s.16(ii) | Authoritative and per employer (P1, P2). Eligibility for the s.16(ii) deduction is derived from this mapping only: `CENTRAL_GOVERNMENT` and `STATE_GOVERNMENT` eligible; `PSU`, `PRIVATE`, `OTHER` not eligible; `UNKNOWN` cannot be settled and blocks only when it matters (old regime and an allowance received). The mapping is a working design pending CA approval (`DRAFTER_UNVERIFIED`; Q6, Q19). The official ITR-1 return-utility validation rules for AY 2026-27 treat Central Government, State Government and PSU employees alike for s.16(ii) (rules 57 and 58); that is a validation rule, not the statutory wording, and is not applied here until the CA decides Q19. |
| `employerCategoryBasis` | Enum `PREPARER_CONFIRMED` \| `DOCUMENT_EVIDENCE` \| `SYNTHETIC_TEST_ASSUMPTION` | yes | R12 | How the category was established; a category read from a document is a proposal until confirmed. |
| `basicSalary` | Money | yes | s.17(1)(i) | Also the base for HRA and EA percentages unless the CA decides otherwise (Q6). |
| `dearnessAllowanceFormingPartOfSalary` | Money | when applicable | rule 2A "salary" | Defaults to absent, not zero; absent blocks only the HRA rule that needs it. |
| `commissionAsPercentOfTurnover` | Money | when applicable | rule 2A "salary" | |
| `bonus`, `commissionOther` | Money | optional | s.17(1)(iv) | Taxable; part of gross. |
| `taxableAllowances[]` | list of `{label, amount}` | optional | s.17(1)(iv) | Fully taxable allowances not otherwise listed (for example special allowance). |
| `houseRentAllowanceReceived` | Money | optional | s.10(13A) | |
| `entertainmentAllowanceReceived` | Money | optional | s.16(ii) | |
| `leaveEncashment`, `gratuity`, `pension`, `otherRetirementReceipts[]` | Money / list | optional | s.17(1) | Recorded; taxable amount derived only for the included cases in the scope document. |
| `perquisites17_2[]` | list of `{clause, description, value, evidence}` | optional | s.17(2) | Only clause `17(2)(iv)` with an evidenced amount is supported. Others block (scope document). |
| `profitsInLieu17_3[]` | list of `{clause, description, value, exemptionClaimed}` | optional | s.17(3) | Only `17(3)(i)` compensation on termination, with `exemptionClaimed = 0.00`. |
| `professionalTaxPaid` | Money | optional | s.16(iii) | Amount paid in the previous year. |
| `employerReported` | object | optional evidence | Form 16 Part B | Section 4. |
| `exemptionClaims[]` | list `{section, claimedAmount}` | optional | s.10 | Any section outside the supported list blocks. |
| `otherIncomeReportedToEmployer[]` | list `{label, amount}` | optional | s.15 does not reach it | Never summed into salary (section 5.6). |
| `evidence` | document ids and references | recommended | R12 | Each component links to a confirmed fact or a document; a manual entry is allowed and is marked `MANUAL`. |

### 3.3 Taxpayer HRA facts (old regime only)

HRA facts are held **per residence-occupation period at taxpayer level** (working design, Q17 Option A; CA approval pending). A residence record
names the employments whose HRA and salary belong to it, so that rent is considered once. There is no mandatory 12-month condition;
the number of months is derived from the dates. In the restricted release a residence record is valid when its occupancy period
equals the employment period (or lies within the union of the employment periods of the employments it lists); the single-employer case
is the degenerate form of the same record.

| Field | Type | Required | Provision | Notes |
| --- | --- | --- | --- | --- |
| `residenceRef` | stable id | yes | rule 2A | One record per residence-occupation period. |
| `employerRefs[]` | list of `employerRef` | yes | rule 2A | Employments whose HRA is aggregated and whose rule 2A salary is aggregated for this period. |
| `occupancyFrom`, `occupancyTo` | Date | yes if HRA received and old regime | rule 2A, "for the relevant period" | Months are derived (1 to 12). `occupancyDatesBasis` records whether the dates are `PREPARER_CONFIRMED`, `DOCUMENT_EVIDENCE` or, in fixtures only, `SYNTHETIC_TEST_ASSUMPTION`. |
| `occupancyBasis` | Enum `EQUALS_EMPLOYMENT_PERIOD` | `WITHIN_UNION_OF_EMPLOYMENT_PERIODS` | `SEQUENTIAL_WITHIN_EMPLOYMENT_PERIOD` | yes | rule 2A | The last value is scope D-09b and blocks. A period that differs from the employment period for any other reason is D-09a and blocks. |
| `rentPaidForPeriod` | Money | yes if HRA received and old regime | rule 2A | Actual rent for the whole residence-occupation period, **counted once**. Absent blocks (`MISSING_REQUIRED_FACT`); `0.00` is a recorded value and means no rent was paid. |
| `residenceCityClass` | Enum `METRO_PER_RULE_2A` | `NON_METRO` | yes | rule 2A | The city list is rule text (`B-05`), kept as a release parameter. |
| `landlordPanProvided` | Boolean | null | when annual rent > threshold | CBDT guidance (`B-06`) | Missing when required yields a warning, not a silent pass (Q9). |
| `rentPaidToRelatedParty` | Boolean | null | optional | evidence | `true` produces `HRA_RELATED_PARTY_EVIDENCE_REQUIRED` (D-09d); does not change the arithmetic. |
| `ownsResidenceClaimedAsRented` | Boolean | yes | s.10(13A) requires rent actually paid | `true`: the exemption is nil, the HRA stays taxable, `HRA_EXEMPTION_NOT_ADMISSIBLE` is reported, the figure is produced (Q20). |

## 4. Form 16 Part B → internal model (evidence mapping)

Form 16 Part B values are stored as `employerReported` evidence on the employment, with the parser's page, snippet and
confidence. They are compared with the engine's own figures; they never feed them.

| Employer-reported item (Form 16 Part B) | Parser fact today (synthetic layout) | Stored as | Used for | Never used for |
| --- | --- | --- | --- | --- |
| Gross salary (item 1) | `SALARY_GROSS` | `employerReported.grossSalary` | Reconciliation against computed gross | Computed gross |
| Allowances exempt under section 10 (item 2) | `SALARY_EXEMPT_ALLOWANCES` (a single total) | `employerReported.exemptions[]` (per section when the layout gives a breakup, otherwise one unclassified total) | Warning `EMPLOYER_EXEMPTION_NOT_ADMISSIBLE_UNDER_SELECTED_REGIME` or `EMPLOYER_EXEMPTION_UNCLASSIFIED`; a prompt to collect the underlying facts | Admitting any exemption |
| Perquisites / profits in lieu (items on Part B) | `SALARY_PERQUISITES` (a single total) | `employerReported.perquisitesTotal` | Prompt to enter each perquisite with its clause | Valuing perquisites |
| Deductions under section 16 (standard deduction, entertainment allowance, tax on employment) | not parsed | `employerReported.section16Deductions` | Warning when the employers' standard deductions sum above the statutory maximum | Deducting |
| Income chargeable under the head Salaries | `SALARY_TAXABLE` | `employerReported.taxableSalary` | Reconciliation difference `EMPLOYER_TAXABLE_SALARY_DIFFERS` | Computed salary income |
| Tax deducted | `TDS_DEDUCTED`, `TDS_DEDUCTOR` | existing TDS credit workflow | Credits and 26AS reconciliation (outside this head) | Salary |
| Whether the employer applied the new regime for TDS | not parsed | `employerReported.tdsRegimeUsed` | Explaining a regime-driven difference | The taxpayer's `selectedRegime` |
| Other income reported by the employee for TDS | not parsed | `otherIncomeReportedToEmployer[]` | A warning that it is excluded | Salary |
| Employer name, TAN | `EMPLOYER_NAME`, `EMPLOYER_TAN` | identity fields | Matching and multi-employer detection | — |

Parser limits to state to reviewers: it reads one synthetic text layout; it extracts single totals where an official form
shows a breakup; it has no OCR path in production; it is **not** verified against any official or genuine layout. Official
layout support requires genuine authorised samples and an independent mapping review (`B-09`, `SAMPLE_SUBMISSION_CHECKLIST.md`).
No claim of official-layout support appears anywhere in the product.

## 5. Computation sequence and formulas

All arithmetic is exact decimal. "round" means no rounding unless a section says so (section 8).
Let `r` be the selected regime. Parameters are `SAL.*` codes defined in the proposed manifest.

### 5.1 Step order (per case)

1. Validate inputs (section 9). Any blocker stops the computation and no salary figure is reported.
2. For each employment `e`, compute the components `S1(e)`, `P(e)`, `L(e)` (5.2–5.4).
3. Compute gross salary `G = Σ_e [ S1(e) + P(e) + L(e) ]`.
4. Compute admissible section 10 exemptions `X` (5.5), regime-dependent.
5. Compute the salary after exemptions `N = G − X`.
6. Compute section 16 deductions (5.7): `EA`, `SD`, `PT`, regime-dependent.
7. Salary income `I = max(0, N − EA − SD − PT)` and report the amount of any floor applied.

### 5.2 Salary under section 17(1) — `S1(e)`

`S1(e) = basicSalary + dearnessAllowanceFormingPartOfSalary? + bonus + commissionOther + Σ taxableAllowances + houseRentAllowanceReceived + entertainmentAllowanceReceived + (retirement receipts recorded as taxable in scope)`.
Absent optional components contribute nothing **only when the form records them as absent**; the schedule must collect each as an explicit value or an explicit "none". Included components are listed in the scope document; anything else blocks.
Trace line: `SALARY.GROSS.17_1` per employer. Basis: `DRAFTER_UNVERIFIED` (B-01).

### 5.3 Perquisites — `P(e)`

`P(e) = Σ value(perquisite)` for supported perquisites. Supported: `17(2)(iv)`, value = the amount paid by the employer, with evidence. No valuation formula is applied. Rule 3 valuation is deferred. Any other clause blocks (`SALARY_COMPONENT_UNSUPPORTED`; scope D-01, D-03, D-04). The two limits that became "as may be prescribed" from 1 April 2026 (`VERIFIED_ARCHIVED`, FA 2025 s.9) apply from the day after the AY 2026-27 previous year ends; they are **not an AY 2026-27 blocker** and are tracked for the following tax year (scope D-02). Their prescribed amounts (Notification 133/2025, identified in the register, `B-04`, not archived) are not applied to AY 2026-27 without a documented CA interpretation. For AY 2026-27 the proposed treatment **retains the pre-amendment thresholds** (the words replaced by Finance Act 2025 clause 9: "fifty thousand rupees" in s.17(2)(iii)(c) and "two lakh rupees" in the proviso limb (B)), subject to CA confirmation (Q18); no fixture applies either threshold. Every perquisite that depends on a limit is outside the release anyway through the "any other clause" rule.
Trace line: `SALARY.PERQUISITES.17_2`.

### 5.4 Profits in lieu of salary — `L(e)`

`L(e) = Σ value` for supported items: `17(3)(i)` compensation on termination, `exemptionClaimed = 0.00`. Anything else blocks.
Trace line: `SALARY.PROFITS_IN_LIEU.17_3`.

### 5.5 Section 10 exemptions — `X`

Included in the initial release **with restrictions**: section 10(13A) only. Everything else is deferred and blocks when claimed or when an employer reports it as exempt without the facts to admit it.

**HRA (old regime only), computed once per residence-occupation period at taxpayer level (Q17 Option A; DRAFTER_UNVERIFIED):**
for a residence record `R` with employments `E(R)`:
- `salaryR` = Σ over `E(R)` of (`basicSalary` + `dearnessAllowanceFormingPartOfSalary` + `commissionAsPercentOfTurnover`), the rule 2A salary for the occupation period (definition `DRAFTER_UNVERIFIED`, Q6). Employments that do not pay HRA but are listed in `E(R)` still contribute their salary (the open sub-question of Q17).
- limb (a) = Σ over `E(R)` of `houseRentAllowanceReceived`
- limb (b) = `SAL.HRA.METRO_PERCENT` × `salaryR` if `METRO_PER_RULE_2A`, otherwise `SAL.HRA.NON_METRO_PERCENT` × `salaryR` (draft 50% and 40%)
- limb (c) = `max(0, rentPaidForPeriod − SAL.HRA.RENT_EXCESS_PERCENT × salaryR)` (draft 10%); rent is taken **once** for the residence
- `HRAexempt(R) = min(a, b, c)`; `X = Σ_R HRAexempt(R)`.
No employer-wise proportional allocation of rent is used or invented. With one employment the formula reduces to the single-employer form. Several residences in one employment (sequential or concurrent) are D-09b and D-09c and block until the CA decides whether separate calculation periods are admitted.
Conditions: `selectedRegime = OLD_REGIME`; `ownsResidenceClaimedAsRented = false`; rent paid for the period; occupancy period as described in 3.3. Each residence record uses its own months, salary and rent, so a six-month employment uses its own six-month salary and rent. If the taxpayer owns the residence claimed as rented, or no rent was paid, `HRAexempt = 0`, the HRA remains in gross salary, and `HRA_EXEMPTION_NOT_ADMISSIBLE` is reported; where the employer reports an HRA exemption that conflicts with the recorded rent, `HRA_EVIDENCE_CONFLICT_REVIEW_REQUIRED` is also reported and the reported exemption is not applied (Q20). Under `NEW_REGIME`, `HRAexempt = 0` and a warning is emitted when HRA was received or the employer reported an HRA exemption.
Trace line: `SALARY.EXEMPTION.HRA`, citing s.10(13A), rule 2A, and (new regime) s.115BAC(2)(ii).
No exemption is ever admitted because Form 16 reports it.

### 5.6 What is excluded from salary

Income reported to the employer for TDS that is not salary (for example interest) is not added to `G`. It produces `OTHER_INCOME_REPORTED_TO_EMPLOYER_EXCLUDED_FROM_SALARY` and is directed to its own schedule. Family pension is income from other sources (not archived; `DRAFTER_UNVERIFIED`); it is routed to the other-sources schedule, never added to `G`, and does not block the salary figure (scope U-03).

### 5.7 Section 16 deductions

Deductions are computed on the salary after exemptions `N`.

| Deduction | Old regime | New regime | Formula | Trace line |
| --- | --- | --- | --- | --- |
| s.16(ia) standard deduction | allowed | allowed | `SD = min(N, SAL.STANDARD_DEDUCTION.<regime>)`, applied **once** to the aggregate salary of the year (6.3). Draft caps: ₹50,000 old, ₹75,000 new. | `SALARY.STANDARD_DEDUCTION` |
| s.16(ii) entertainment allowance | employer category `CENTRAL_GOVERNMENT` or `STATE_GOVERNMENT` only (3.2). Otherwise `EA = 0`; the allowance stays in gross salary and is taxed; `ENTERTAINMENT_ALLOWANCE_NOT_ALLOWED` (W). `UNKNOWN` with an allowance received blocks (`EMPLOYER_CATEGORY_UNKNOWN`). | **not allowed** (s.115BAC(2)(ii) excludes s.16 other than (ia)) | `EA = min(SAL.EA.CAP, SAL.EA.BASIC_PERCENT × basicSalary, entertainmentAllowanceReceived)`; draft 5,000 and 20%. "Salary exclusive of any allowance, benefit or perquisite" is read as `basicSalary` (Q6). | `SALARY.ENTERTAINMENT_ALLOWANCE` |
| s.16(iii) tax on employment | allowed as paid | **not allowed** | `PT = professionalTaxPaid`; no cap is computed by the engine; the constitutional ceiling is a CA question (Q10). A value above the ceiling is a validation warning once the CA supplies it. | `SALARY.PROFESSIONAL_TAX` |

`SD` is limited by `N` (salary after exemptions, before `EA` and `PT`), so the three deductions do not depend on each other's order; the total is then floored at zero. Whether the cap in s.16(ia) should instead be tested against salary after the other section 16 deductions, or against section 17(1) salary only, is CA question Q4; the draft cases are chosen so the answer does not change them.

### 5.8 Salary income

`I = max(0, N − EA − SD − PT)`. If the floor applies, the trace records the amount floored and a warning `SALARY_INCOME_FLOORED_AT_ZERO`. Output also exposes, for every line, the employer-reported counterpart and the difference (reconciliation, section 7).
Trace line: `SALARY.INCOME`, legal provision `ss.15–17`.

## 6. Eligibility and regime behaviour

### 6.1 Regime availability summary

The full table, including each exemption and deduction, is in `SALARY_REGIME_COMPARISON.md`. In short, for the initial release:
`HRA`, `entertainment allowance` and `tax on employment` are old-regime only; the standard deduction is available in both with different amounts;
perquisites under 17(2) and profits in lieu under 17(3) are regime-independent as to inclusion.

### 6.2 Dual-regime view

The engine computes salary income for the selected regime. A regime comparison (both regimes side by side) is a later
milestone that consumes this module twice; it is not part of this specification.

### 6.3 Multiple employers

- Each employment is a separate `SalaryEmployment` with its own period and identity (`employerRef`).
- `G` sums across employments. The standard deduction is applied once to the aggregate `N`; it is **not** per employer
  (`DRAFTER_UNVERIFIED`; Q3). Employers' Form 16 each show a standard deduction; their sum is compared with the statutory
  maximum and a warning is raised when it exceeds it (`EMPLOYER_STANDARD_DEDUCTION_AGGREGATE_EXCEEDS_CAP`).
- Sequential **and overlapping** periods are supported (working design, Q3 pending). Each employment stays a separate record with its
  own period, components, category, HRA facts and Form 16 evidence; nothing is merged. Overlap produces the warning
  `EMPLOYMENT_PERIODS_OVERLAP` and never blocks by itself. There is still exactly **one** standard deduction on the aggregate.
- HRA for overlapping employments is computed once per residence-occupation period at taxpayer level (5.5, Q17 Option A): aggregate HRA received, aggregate rule 2A salary and the rent counted once. The specification does **not** allocate rent between employers. If only one concurrent employer pays HRA, the other employer's salary still counts toward the aggregate rule 2A salary under Option A; whether it should is the open sub-question of Q17.
- Employer-reported taxable salaries are summed for reconciliation only.
- The existing synthetic release keeps blocking on more than one employer; the statutory release replaces that blocker for the supported pattern only.

## 7. Reconciliation with Form 16 (evidence, not calculation)

For each employment and in aggregate, the engine reports `computed − employerReported` for: gross salary, exempt allowances,
section 16 deductions and taxable salary. Differences produce warnings with codes in section 9. They never change a computed figure.
A regime mismatch between `selectedRegime` and `employerReported.tdsRegimeUsed` is reported as the likely cause when present.

## 8. Rounding

- No statutory rounding applies inside the salary head (`DRAFTER_UNVERIFIED`; the rounding provisions s.288A/s.288B apply to total income and tax — `B-08`, `KB-011`).
- All computation uses exact decimals with two decimal places carried; percentage results that do not terminate within two places are a **blocker** for the CA to specify a rounding rule (none occurs in the candidate cases).
- Output money is formatted to two decimals. No float is used anywhere (R6).

## 9. Validation, blockers and warnings

`B` = blocker (no salary figure; run fails closed). `W` = warning (figure produced; item reported).

| Code | Kind | Condition |
| --- | --- | --- |
| `MISSING_REQUIRED_FACT` | B | A fact required by an applicable rule is `null` (for example rent paid with HRA received under the old regime). Never treated as zero. |
| `INVALID_INPUT_AMOUNT` | B | Not a decimal string with ≤2 places, or negative where not permitted. (Existing code, reused.) |
| `PREVIOUS_YEAR_MISMATCH` | B | An employment period lies outside FY 2025-26, or `periodFrom > periodTo`. |
| `SALARY_COMPONENT_UNSUPPORTED` | B | A component that could change the figure and is outside the supported list is present (for example a 17(2) clause other than (iv)). |
| `SALARY_EXEMPTION_UNSUPPORTED` | B | An exemption claim or an employer-reported exemption for a section outside 10(13A) is present, or an exemption is claimed against a restricted item (S-07, S-08). (Existing code, reused.) |
| `HRA_FACTS_INCOMPLETE_OR_UNSUPPORTED` | B | HRA facts need an occupancy period that differs from the employment period, sequential or concurrent residences (scope D-09a to D-09c). |
| `EMPLOYER_CATEGORY_UNKNOWN` | B | Old regime, an entertainment allowance is received and the employer category is `UNKNOWN` (eligibility cannot be settled and would change the figure). |
| `EMPLOYMENT_PERIODS_OVERLAP` | W | Periods overlap (supported; reported for reviewer attention). |
| `HRA_EXEMPTION_NOT_ADMISSIBLE` | W | The taxpayer owns the residence claimed as rented or no rent was paid; exemption nil, HRA taxed (Q20). |
| `HRA_EVIDENCE_CONFLICT_REVIEW_REQUIRED` | W | The employer reports an HRA exemption but the recorded rent is nil or the taxpayer owns the residence; the reported exemption is not applied and a reviewer must resolve the conflict (Q20). |
| `HRA_RELATED_PARTY_EVIDENCE_REQUIRED` | W | Rent paid to a related party (D-09d). |
| `SECTION_89_RELIEF_NOT_COMPUTED` | W | Arrears or advance salary received; relief under section 89 is a later tax-computation feature (D-15). |
| `FAMILY_PENSION_ROUTED_TO_OTHER_SOURCES` | W | Family pension recorded; routed to other sources, not salary (U-03). |
| `PERQUISITE_THRESHOLD_UNRESOLVED` | — | **Withdrawn for AY 2026-27** (scope D-02). Retained only as a name for the following tax year's release. |
| `REGIME_NOT_SELECTED` | B | `selectedRegime` is absent. |
| `RULE_RELEASE_UNAVAILABLE` | B | No approved statutory release for the period (existing routing behaviour). |
| `EMPLOYER_EXEMPTION_NOT_ADMISSIBLE_UNDER_SELECTED_REGIME` | W | Employer reported an exemption that the selected regime disallows. |
| `EMPLOYER_EXEMPTION_UNCLASSIFIED` | W | Employer reported a total exemption with no section breakup. |
| `EMPLOYER_STANDARD_DEDUCTION_AGGREGATE_EXCEEDS_CAP` | W | Sum of employer-reported standard deductions exceeds the statutory maximum. |
| `EMPLOYER_TAXABLE_SALARY_DIFFERS` | W | Computed and employer-reported taxable salary differ. |
| `PROFESSIONAL_TAX_NOT_DEDUCTIBLE_NEW_REGIME` | W | Tax on employment recorded under the new regime. |
| `ENTERTAINMENT_ALLOWANCE_NOT_ALLOWED` | W | Entertainment allowance received but the employer category is not `CENTRAL_GOVERNMENT` or `STATE_GOVERNMENT`, or the new regime applies. The allowance stays taxable; the figure is produced. |
| `OTHER_INCOME_REPORTED_TO_EMPLOYER_EXCLUDED_FROM_SALARY` | W | Other income was reported to the employer for TDS. |
| `LANDLORD_PAN_MISSING` | W | Annual rent above the guidance threshold and no landlord PAN (`B-06`, Q9). |
| `SALARY_INCOME_FLOORED_AT_ZERO` | W | Deductions exceed salary after exemptions. |

Blockers reuse the existing issue-collector contract (`code`, `message`, `path`); warnings carry the line codes affected.

## 10. Exclusions from the initial release

Deferred or unsupported items are listed with their treatment in `SALARY_SUPPORTED_SCOPE.md`; only items that could change the salary
figure block. In particular: perquisites valued under rule 3, specified securities and sweat equity, employer contributions above
limits, LTA, gratuity, leave encashment, VRS, commuted pension, section 10(14) allowances (a product-scope deferral, not a statement
that they are disallowed), foreign-source salary and tax-equalisation cases, and part-year, sequential, concurrent-residence HRA.
Routed without blocking: relief under s.89, family pension and ITR-1 ineligibility conditions. Chapter VI-A deductions (80CCD(2) employer NPS, 80C and others),
which belong to a later deductions milestone. No capital-gains, PGBP, house-property or other-sources computation is specified here.

## 11. Architecture and release integration

- **Release.** A new statutory release (separate code and id, never a mutation of `ENGINE-TEST-NON-STATUTORY`) carries the
  parameters in the proposed manifest, legal sources with archived SHA-256, and CA approvals (`PROPOSED_SALARY_RELEASE_MANIFEST.yml`).
  Existing hash locks and release immutability (R7) are preserved; a correction is a new release.
- **Rules.** One rule-metadata file per rule (`ACT1961.AY2026-27.SALARY.*`), each `DRAFT` until its source is `SOURCE_VERIFIED` and a CA reviews it (R1, R2).
- **Engine.** A new pure module consumes per-employer inputs and the reader of approved parameters; no clock, database or file access (R6). The existing synthetic module keeps its behaviour for the synthetic release.
- **Snapshots and runs.** Inputs enter through the existing confirmed-input snapshot, so salary components must become snapshot sections (an additive change to the canonical payload, with a new schema version; old snapshots stay readable and are reported unverifiable by the currency check). Runs remain immutable and hash-pinned; approvals remain bound to the snapshot, release and output hashes (R13).
- **Maker-checker.** Unchanged. The release itself needs a CA reviewer approval of scope `RELEASE`.
- **Promotion gate.** No rule is promoted until: archived official sources; CA-approved specification; independently calculated expected results; approved golden fixtures; reviewer approval. None is satisfied by this package.

## 12. Traceability matrix (line → provision → parameter → input)

| Trace line | Provision | Parameter code(s) | Main inputs |
| --- | --- | --- | --- |
| `SALARY.GROSS.17_1` | ss.15, 17(1) | — | components per employer |
| `SALARY.PERQUISITES.17_2` | s.17(2)(iv) | — | perquisite value and evidence |
| `SALARY.PROFITS_IN_LIEU.17_3` | s.17(3)(i) | — | compensation value |
| `SALARY.GROSS` | ss.15, 17 | — | sum of the above |
| `SALARY.EXEMPTION.HRA` | s.10(13A); rule 2A; s.115BAC(2)(ii) | `SAL.HRA.METRO_PERCENT`, `SAL.HRA.NON_METRO_PERCENT`, `SAL.HRA.RENT_EXCESS_PERCENT`, `SAL.HRA.METRO_CITIES` | HRA received, salary for rule 2A, rent, city class |
| `SALARY.ENTERTAINMENT_ALLOWANCE` | s.16(ii) | `SAL.EA.CAP`, `SAL.EA.BASIC_PERCENT`, `SAL.EA.ELIGIBLE_EMPLOYER_CATEGORIES` | EA received, basic, employer category, regime |
| `SALARY.STANDARD_DEDUCTION` | s.16(ia); s.115BAC(1A) | `SAL.STANDARD_DEDUCTION.OLD`, `SAL.STANDARD_DEDUCTION.NEW` | salary after exemptions, regime |
| `SALARY.PROFESSIONAL_TAX` | s.16(iii); s.115BAC(2)(ii) | — | tax paid, regime |
| `SALARY.INCOME` | ss.15–17 | — | all of the above |

## 13. Open items

All open legal questions are numbered in `SALARY_CA_DECISION_REGISTER.md` (Q1…Q20; Q17 to Q20 added in Phase 9A.4). The specification is complete for review but **not
approved**, and Phase 9B must not start until the CA register records approval of each decision and the blockers in the source register are closed.
