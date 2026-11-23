# Phase 9A.4 — remaining salary design decisions (N-1 to N-5)

Prepared 23 November 2026. **Decision proposals for the CA. No decision is recorded, no approval identity or date is filled, and no source is
marked verified by this document.** Companion: `FINAL_CA_REVIEW_CHECKLIST.md`. The new decisions are Q17 to Q20 in
`SALARY_CA_DECISION_REGISTER.md` and `CA_REVIEW_PACK.md` (group H); their CA decision and approval fields are blank.

## 1. N-1 — HRA across overlapping employments (decision Q17)

Question: how should HRA be computed at taxpayer level when employments overlap? Statements about rule 2A are `DRAFTER_UNVERIFIED`
(`B-05`, `B-01` not archived); the CA must read the rule text.

| Element | Evaluation | Proposed |
| --- | --- | --- |
| Aggregate HRA received from all relevant employers | Limb (a) is "HRA received"; summing the employments of one residence avoids a limb that ignores a second employer's HRA. Using only one employer's HRA would leave taxable the HRA that the other employer paid | Aggregate across the employments listed for the residence |
| Aggregate rule 2A salary for the relevant residence-occupation period | Limbs (b) and (c) are percentages of salary; if HRA is aggregated, salary must be aggregated over the same employments and the same period or the limbs mismatch | Aggregate basic + DA forming part + commission, over the residence-occupation period (definition itself is Q6) |
| Actual rent considered once | Rent is one fact per residence-period; counting it per employer would double the limb (c) benefit | Rent is recorded once on the residence record (`rentPaidForPeriod`) |
| Separate calculation periods for sequential residences | Plausible (one calculation per residence-occupation period) but needs per-period salary evidence and a decision whether a part-year salary is apportioned (an apportionment rule the package does not invent) | Keep deferred (scope D-09b, SAL-C20 blocked) until the CA admits separate periods; if admitted, one calculation per residence record |
| Only one concurrent employer provides HRA | Two readings: (i) aggregate the salary of all concurrent employments in the period; (ii) use only the salary of the HRA-paying employment | Option (i) is the working design; the alternative is recorded, not adopted |
| Employer-wise proportional rent allocation | Not evaluated and not specified: no source supports a proportional rule and the package does not invent one | Not used by any specification line or fixture |

Worked effect (synthetic, draft parameters, all unverified):

| Case | Method | Exempt HRA | Salary income |
| --- | --- | --- | --- |
| SAL-C18 (both employers pay HRA, rent 200000.00 once) | Option A (aggregate HRA 150000.00, salary 600000.00) | 140000.00 | 660000.00 |
| SAL-C19 (one employer pays HRA, rent 150000.00) | Option A (i): aggregate salary 700000.00 | 80000.00 | 670000.00 |
| SAL-C19 | Alternative (ii): salary of the HRA-paying employment 500000.00 | 100000.00 | 650000.00 |
| SAL-C20 (sequential residences) | not computed; blocked by scope D-09b | — | — |

Recommendation (not a decision): Option A for the first release, with sub-question (i) versus (ii) answered by the text of rule 2A, and
sequential residences kept deferred until the CA rules on separate calculation periods. The revised specification (3.3, 5.5, 6.3) and
scope (S-05, S-06) implement Option A as the working design; the earlier `HRA_RENT_ALLOCATION_UNRESOLVED` blocker and the rent-allocation
wording are withdrawn because they implied an employer-wise allocation.

## 2. N-2 — Notification 133/2025 and the commencement distinction (decision Q18)

| Item | Record |
| --- | --- |
| Notification | No. 133/2025, G.S.R. 555(E), 18 August 2025, inserting rules 3C and 3D in the Income-tax Rules, 1962 (as supplied; unverified) |
| Archive status | **`IDENTIFIED_NOT_ARCHIVED`.** No source bytes, hash, retrieval record, identity check by a named person or CA source confirmation exist. The identification text is a claim, and rules 3C and 3D were not read |
| Act amendment | Finance Act 2025, section 9: section 17(2)(iii)(c) "fifty thousand rupees" and the proviso limb (B) "two lakh rupees" are replaced by "such amount as may be prescribed", with effect from **1 April 2026** (`VERIFIED_ARCHIVED`, read in the archived Act) |
| Commencement distinction | The notification was published before the Act's amendment starts. The two dates are different and the package never uses the notification's date as the commencement of the limits; the notification's own commencement is read from its bytes |
| Proposed AY 2026-27 treatment | **Retain the pre-amendment thresholds** (the replaced words) for AY 2026-27, because the Act's amendment starts after FY 2025-26 ends; the notification's amounts (₹4 lakh and ₹8 lakh, as supplied) are not applied; perquisites that depend on a threshold stay outside the release (D-01). **Subject to CA confirmation (Q18).** |
| Where recorded | Register sections 3.1, 4 (B-04), 4.1; manifest source `NOTIF-133-2025` (`verification: IDENTIFIED_NOT_ARCHIVED`, hash `null`, `used_by_parameters: []`); scope D-02; specification 5.3 |

## 3. N-3 — PSU eligibility for section 16(ii) (decision Q19)

Official AY 2026-27 ITR-1 validation rules (`ITR1-VALIDATION-AY2026-27`, Version 1.0, 15 May 2026, held in the archive; hash in the
register): rule 57, under the old regime Central Government, State Government and PSU employees may have the allowance up to ₹5,000 or
one-fifth of salary, whichever is lower; rule 58, no allowance to other employees under the old regime; rule 163, nil under the new
regime. The schema's employer categories include `CGOV`, `SGOV` and `PSU` plus pensioner categories.

| | Statutory wording of section 16(ii) | Return-utility validation |
| --- | --- | --- |
| Who qualifies | **Not archived** (B-01); the CA reads the Act | Central, State and PSU employees |
| Meaning of the limit | Not archived | "Lower of ₹5,000 and one-fifth of salary" (no mention of the amount received) |
| Status | Primary law (R4) | Technical validation (R4); not the meaning of law |

What this document does **not** do: it does not decide that PSU is eligible; it does not change the working mapping
(`SAL.EA.ELIGIBLE_EMPLOYER_CATEGORIES` stays Central and State Government only, `DRAFTER_UNVERIFIED`); it does not mark the parameter
verified; and it does not treat the utility as the Act. If the Act and the utility differ, R4 requires raising it. SAL-C26 shows the
consequence: ₹5,000 less deduction under the working mapping (730000.00), 725000.00 if the CA includes PSU. The pensioner
categories (`PE`, `PESG`, `PEPS`) are not in the six-category working enumeration and are noted for the CA.

## 4. N-4 — HRA without actual rent (decision Q20)

Retained as drafted: no exemption; the full HRA stays taxable; `HRA_EXEMPTION_NOT_ADMISSIBLE` is a warning and not an automatic salary
block; where employer evidence conflicts (Form 16 reports an exemption while the recorded rent is nil), `HRA_EVIDENCE_CONFLICT_REVIEW_REQUIRED`
asks a reviewer to resolve it and the employer's figure is not applied. Cases: SAL-C21 (owner-occupied, 750000.00), SAL-C22 (no rent,
conflicting Form 16, 550000.00).

## 5. N-5 — twelve additional candidate cases (SAL-C17 to SAL-C28)

The brief refers to cases "as described in the review"; no review text was supplied, so the twelve were derived from the coverage gaps
listed in revision log N-5 and from N-1, N-3 and N-4. If the review described a different set, only the fixtures change.

| Case | Purpose | Regime | Result | Main legal assumption / dependency | Source blockers |
| --- | --- | --- | --- | --- | --- |
| C17 | Overlapping employments, no HRA; one aggregate standard deduction | Old | 750000.00 | S-06, Q3, Q4 | B-01, B-03 |
| C18 | Both overlapping employers pay HRA; aggregate HRA, rent once | Old | 660000.00 | Q17 Option A | B-01, B-05 |
| C19 | Only one concurrent employer pays HRA | Old | 670000.00 (alt 650000.00) | Q17 sub-option | B-01, B-05 |
| C20 | Two sequential residences | Old | BLOCKED | D-09b | B-05 |
| C21 | HRA received, taxpayer owns the residence | Old | 750000.00 | Q20 | B-01, B-05 |
| C22 | No rent, Form 16 exemption conflicts | Old | 550000.00 | Q20 | B-01, B-05 |
| C23 | Six-month employment, period-based HRA, metro | Old | 300000.00 | Q7, Q8 | B-01, B-05 |
| C24 | Ordinary periodic pension from a former employer | New | 315000.00 | S-11, Q4 | B-01, B-02 |
| C25 | Arrears and advance salary; section 89 not computed | New | 675000.00 | S-12, D-15 | B-01, B-02 |
| C26 | Entertainment allowance, PSU employer | Old | 730000.00 (alt 725000.00) | Q19 | B-01 |
| C27 | Entertainment allowance, unknown employer category | Old | BLOCKED | P2 | B-01 |
| C28 | Entertainment allowance, private employer | Old | 670000.00 | S-04 | B-01 |

All are synthetic ("Synthetic …" employers, no PAN-shaped value), `UNAPPROVED_CANDIDATE`, `NOT_REVIEWED`, outside the canonical QA fixture
directory, carry `legal_assumptions`, `source_blockers` and, where a result depends on an open decision, `decision_dependencies`. Expected
amounts were hand-calculated and then matched by a separately written recomputation; alternatives were recomputed too. Not covered: a
`STATE_GOVERNMENT` entertainment-allowance case (same result as central government), part-year occupancy inside a longer employment (D-09a),
related-party rent (D-09d), concurrent residences (D-09c), family pension.

## 6. Fixture integrity

- SAL-C05, C06, C07 and C16 were converted to the same residence-level HRA structure as the new cases; their expected output, status and
  review blocks are byte-identical to the previous commit (asserted by the build script and the audit).
- Every HRA occupancy date in every fixture carries `occupancy_dates_basis: SYNTHETIC_TEST_ASSUMPTION`.
- No fixture is promoted; nothing was written under `packages/qa-fixtures`.

## 7. Verification (run on Node 26.13.0)

| Check | Result |
| --- | --- |
| Node and package manager | Node v26.13.0, pnpm 12.21.0; the repository's engine check passed with no relaxation |
| `pnpm format:check` (Prettier) | Passed. **The repository's `.prettierignore` excludes `docs/`**, so this gate does not examine the statutory documents or fixtures; they were not reformatted (a Prettier run that ignores that file would rewrite every table and JSON array in files from earlier phases) |
| `pnpm validate:fixtures` | Passed, unchanged (1 DRAFT manifest, as before; the candidates are outside its scope) |
| `pnpm validate:rules` | Passed: no rule metadata or release files exist |
| `pnpm validate:openapi` | Passed |
| Audit of the 28 candidates (read-only, separate code path, integer paise) | 28 parse; 23 computed amounts reproduced; 5 blocked cases (C14, C15, C16, C20, C27) carry no amount; no PAN-shaped value; every status `UNAPPROVED_CANDIDATE` / `NOT_REVIEWED`; no provision, parameter or source upgraded to `VERIFIED_ARCHIVED` |
| Existing 13 expected amounts | Unchanged: 725000.00, 750000.00, 0.00, 880000.00, 800000.00, 1450000.00, 925000.00, 647600.00, 625000.00, 785000.00, 885000.00, 825000.00, 850000.00; every `expected_output` of C01 to C16 identical to the previous commit |
| Production rule or release created | None. No file under `packages/` or the knowledge base changed |
| Sources marked `VERIFIED_ARCHIVED` in this increment | None added; the only such statements remain the Finance Act 2025 and Notification 45/2026 findings that already existed |

## 8. What changed

New: this document, `FINAL_CA_REVIEW_CHECKLIST.md`, fixtures `SAL-C17.json` to `SAL-C28.json`. Revised: specification (3.2, 3.3, 5.3, 5.5, 6.3, 9, 13),
supported scope (S-04, S-05, S-06, D-02, D-09b, coverage), legal source register (sections 3, 4.1, 4.2), proposed manifest (notification
commencement distinction, ITR-1 validation source, parameter note), decision register (Q17 to Q20, blank), review pack (group H, recalculation
table), golden-case register (C17 to C28), fixtures C05, C06, C07 and C16 (HRA structure and date marking), README, `PROJECT_STATUS.md`.
