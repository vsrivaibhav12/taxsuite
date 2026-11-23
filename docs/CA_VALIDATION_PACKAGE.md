# CA validation package

Status: **review materials, not approvals** (23 November 2026). Nothing in this package is statutory law, an approved rule or a CA-verified result. No statutory rule release exists. A rule is promoted only with archived legal sources (Act, Rules, notification, with SHA-256 and effective dates), unit and edge tests, regression fixtures, and CA-approved expected results derived independently of this engine (R1, R2, R7, R9).

Each section states what was built, what the CA is asked to decide, and what evidence would close it.

## 1. Surcharge marginal-relief correction

**What changed (synthetic engineering release only).** Boundary tests found that marginal relief at the second and later surcharge thresholds was anchored to the bare tax at the threshold instead of to the total payable there. The total fell by about 281,000 at the second synthetic threshold, so income just above it was under-charged. `computeSurcharge` (`packages/tax-engine/src/computation/surcharge.ts`) now anchors each threshold to the tax plus the surcharge the band below charges at that threshold, recursively (`totalAtThreshold`). The first-threshold behaviour is unchanged.

**Mechanism as implemented.** For income in a band starting at threshold T with rate r: surcharge = tax × r; maximum total = total payable at T under the band below, plus (income − T); relief = max(0, tax + surcharge − maximum total); surcharge payable = surcharge − relief. The total therefore never rises by more than the income above T.

**Tests.** `surcharge.spec.ts` and `boundaries.spec.ts`: continuity and monotonicity one paisa either side of each threshold, and the former defect case.

**Decisions for the CA.**

1. Confirm that the relief rule, as the Act and Finance Act state it for AY 2026-27 under the regimes in scope, is "additional tax and surcharge not to exceed the income above the threshold", and whether the comparison base is tax plus surcharge at the threshold (as built) or something narrower.
2. Confirm treatment at the first threshold and when the surcharge rate falls between bands (for example a capped rate for certain income types).
3. Confirm whether any income component (for example dividend or special-rate income) changes the surcharge rate; none is modelled.

**Evidence needed:** the Finance Act provision and the surcharge schedule with their SHA-256 and effective dates; three hand-worked examples at and around each threshold, supplied by the CA.

## 2. Interest specifications (sections 234A, 234B, 234C and the 2025-Act equivalents)

**What exists.** `computation/interest.ts` evaluates a declarative instruction release: trigger (late filing, tax shortfall, instalment shortfall), rate per month, base methodology (tax less prepaid by the due date, or gross tax), month counting (part month as full, or whole months), minimum base and minimum interest, instalment schedule. It reads due, filing and payment dates from the immutable snapshot. With no effective, cited instruction it reports `MISSING_RULE` and computes nothing; it never reports zero. On a preview the gap is a warning; on a final run it is a blocker. The engine encodes no statutory rate.

**What does not exist.** Any statutory interest instruction. LEGAL-005 is Blocked pending legal sources.

**Decisions the CA must supply (per provision, per framework).**

| Item | Question |
| --- | --- |
| Trigger | Exact condition for each of 234A, 234B, 234C and the Income-tax Act, 2025 provisions, and the transition (section 536) for TY vs AY |
| Base | Assessed tax or tax on total income; which credits (TDS, TCS, advance, self-assessment) reduce it and as of what date |
| Rate and period | Rate per month; start and end dates; whole-month or part-month counting; treatment of the filing date and payment dates |
| Instalments (234C) | Due dates, cumulative percentages, safe harbours, treatment of capital-gains and other special incomes |
| Rounding | Rounding of the base and of the interest (Rule 119A mechanism is wired as an optional hook) |
| Exceptions | Cases where interest does not apply |

**Evidence needed:** archived Act and Rules text with hashes; independently derived worked examples per provision; effective-date table.

## 3. Reconciliation matching logic

See `docs/RECONCILIATION_SPECIFICATION.md`, which defines the criteria, the identity rule (deductor name and amount, never amount alone), the period rule and seven questions for the CA. Changes this cycle: amount-only pairing was removed; a same-amount entered credit with a different or missing payer is now a `NEEDS_REVIEW` candidate; a credit dated outside the case financial year is flagged.

**Evidence needed:** CA answers to the seven questions and a sample of real, authorised AIS and Form 26AS data to test the rules against.

## 4. Form 168 (Annual Tax Statement) layout

The department describes the Annual Tax Statement (Form 168) as the successor to Form 26AS from Tax Year 2026-27 (`docs/IMPORT_SOURCE_FORMATS_2026-11-23.md`). No record layout, schema or sample was found, and the former Form 26AS text and Excel layouts are not published either.

**Position.** No Form 168 adapter exists or is planned until a client-authorised download is available. The register `official-sources.ts` lists every Form 26AS format as `UNVERIFIED_NO_ADAPTER`.

**Decisions for the CA.**

1. Provide a genuine Form 26AS (AY 2026-27 and earlier) and, when available, a Form 168 download with client authorisation, one per available format (text, Excel, PDF).
2. Confirm the Part structure and which parts feed ITR-1: salary TDS, other TDS, TCS, advance and self-assessment tax, high-value transactions.
3. Confirm how the statement's booking status and date fields map to credit eligibility.
4. Confirm which statement is authoritative for a Tax Year 2026-27 case, and the cut-over date between Form 26AS and Form 168.

**How the data will be used:** run `pnpm validate:import-samples` (`docs/IMPORT_VALIDATION_FRAMEWORK.md`) to produce a values-free field inventory; the CA reviews the mapping before any adapter is written.

## 5. First five golden cases

Selection, anonymisation and sign-off are the CA owner's (QA-001A, QA-001B, QA-001C). The intake pack is `docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`; the first slot, `GOLD-AY2026-ITR-1-001`, is reserved in `packages/qa-fixtures/cases/` as a `DRAFT` with no expected values.

| Slot | Case | Coverage | Pipeline paths it exercises |
| --- | --- | --- | --- |
| 1 | `GOLD-AY2026-ITR-1-001` | Resident, one employer, bank interest, TDS credit | Salary, other sources, TDS, AIS and Form 26AS reconciliation, regime comparison |
| 2 | `-002` | Exempt allowances and perquisites | Record-only salary exemptions (currently a blocker), Form 16 breakup |
| 3 | `-003` | House property with salary | Not implemented; waits for CA specification |
| 4 | `-004` | Several heads plus Chapter VI-A deductions, AIS reconciliation | Deduction catalogue, import reconciliation |
| 5 | `-005` | Regime comparison and a rebate or threshold boundary | Rebate, surcharge relief, interest |

**What the CA supplies:** permission record reference, anonymised sources, an expected result prepared on the official utility with a head-wise worksheet, and an attestation. **What the repository must never contain:** real client data, an invented expected result, or any expected value taken from this engine. `pnpm validate:fixtures` enforces status gates, file hashes, path containment and PAN-shaped values.

**These cases also serve import validation:** each case's AIS, Form 26AS and prefill downloads, once authorised, become the first real samples for the validation framework.

## 6. Promotion gate (unchanged)

No statutory release will be created, and no result will be labelled a tax result, until for each rule: the legal source is archived with hash and effective dates; the CA has approved the interpretation; tests, edge cases and regression fixtures exist; and the CA has signed expected results that were not produced by this engine.
