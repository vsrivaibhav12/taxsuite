# Final CA review checklist — salary, AY 2026-27 (Income-tax Act, 1961)

Status: **PRE-APPROVAL CHECKLIST. Every box, decision and signature field is blank.** Prepared 23 November 2026. Completing it is the CA's
act; nothing here records an approval. Phase 9B (implementation) must not start until the CA has formally approved the specification and the
golden cases and the source blockers are closed. Where a reviewer finds a difference between the statutory text and any statement in this
package, the text wins (R4) and the difference is raised, not reconciled silently.

## A. Sources (decide first: Q1)

| # | Item | Done | CA initials / date |
| --- | --- | --- | --- |
| A1 | Q1 retrieval route decided (see `Q1_RETRIEVAL_DECISION_DRAFT.md`) | ☐ | |
| A2 | B-01 Income-tax Act, 1961 as applicable to AY 2026-27 obtained; edition and amended-up-to date stated; Finance Act 2026 content ruled on per provision | ☐ | |
| A3 | B-02 Finance (No. 2) Act, 2024 obtained and the new-regime standard-deduction clauses mapped | ☐ | |
| A4 | B-05 Income-tax Rules, 1962 (rules 2A, 2B, 2BB, 3) and amending notifications obtained; dated consolidation prepared | ☐ | |
| A5 | B-04 Notification No. 133/2025 obtained (still `IDENTIFIED_NOT_ARCHIVED`); bytes, SHA-256, retrieval time (UTC and IST), identity check by a named person, CA source confirmation; commencement of rules 3C and 3D read from the bytes | ☐ | |
| A6 | B-06 circulars identified by number and date, then obtained | ☐ | |
| A7 | ITR-1 validation rules (`ITR1-VALIDATION-AY2026-27`) identity and hash confirmed by a named person | ☐ | |
| A8 | Each statement moved to `VERIFIED_ARCHIVED` only after A2 to A7 evidence is recorded | ☐ | |

## B. Decisions (record in `SALARY_CA_DECISION_REGISTER.md`; the drafter has recorded none)

| # | Decision | Where to read it | Recorded |
| --- | --- | --- | --- |
| B1 | Q2 what section 115BAC(2) disallows (including s.10(14) exceptions) | Review pack group A | ☐ |
| B2 | Q3 aggregate standard deduction and overlapping employments | Group E | ☐ |
| B3 | Q4 standard deduction amounts and what the cap is tested against | Group E | ☐ |
| B4 | Q5, Q6, Q7, Q8, Q9, Q10, Q11, Q12, Q13, Q14, Q15 (see the pack) | Groups B to G | ☐ |
| B5 | Q16 revised supported scope (blocks only where the figure could change; TRACKED class) | `SALARY_SUPPORTED_SCOPE.md` | ☐ |
| B6 | **Q17** HRA across overlapping employments: Option A; sub-option (i) or (ii); sequential residences | `SALARY_DESIGN_DECISIONS_9A4.md` s.1 | ☐ |
| B7 | **Q18** pre-amendment section 17(2) thresholds retained for AY 2026-27; notification tracked for the following tax year | s.2 | ☐ |
| B8 | **Q19** PSU eligibility for section 16(ii): statutory wording versus ITR-1 validation; pensioner categories | s.3 | ☐ |
| B9 | **Q20** HRA without actual rent: no exemption, taxable, warning, review warning on conflicting evidence | s.4 | ☐ |
| B10 | P1 to P6 (employer category enum and mapping, `SAL.*` ids, labels, per-step provisions, `candidate-2`) approved or amended | `SALARY_REVISION_LOG_9A3.md` | ☐ |

## C. Specification review

| # | Item | Done |
| --- | --- | --- |
| C1 | Inputs (3.1 to 3.3, residence-level HRA facts) match the Act and Rules text | ☐ |
| C2 | Formulas (5.2 to 5.8) match the Act and Rules text; parameters in the manifest match | ☐ |
| C3 | Blocker and warning codes (section 9) are right: only items that could change the figure block | ☐ |
| C4 | Regime comparison (`SALARY_REGIME_COMPARISON.md`) confirmed | ☐ |
| C5 | Form 16 evidence mapping confirmed; parser remains synthetic-layouts-only until genuine authorised samples (B-09) | ☐ |

## D. Golden cases (28 candidates; all `UNAPPROVED_CANDIDATE`)

| # | Item | Done |
| --- | --- | --- |
| D1 | Recalculate each of the 23 computed amounts independently from inputs and provisions, without looking at the expected column; record results in the decision register | ☐ |
| D2 | Confirm the five blocked cases (C14, C15, C16, C20, C27) must block and why | ☐ |
| D3 | For SAL-C19 and SAL-C26 confirm which result applies (primary or alternative) once Q17 and Q19 are decided | ☐ |
| D4 | Confirm the synthetic categories and HRA occupancy dates (`SYNTHETIC_TEST_ASSUMPTION`) are acceptable test facts | ☐ |
| D5 | Decide which candidates are promoted through `DRAFT → ANONYMISED → CA_VERIFIED → APPROVED` (QA-001A/B/C); none has been | ☐ |
| D6 | Decide whether the cases listed as not covered (STATE_GOVERNMENT allowance, part-year occupancy, related-party rent, concurrent residences, family pension) are needed | ☐ |

## E. Release gate (`SALARY_CA_DECISION_REGISTER.md` section 5)

| # | Item | Done |
| --- | --- | --- |
| E1 | Every source blocker closed | ☐ |
| E2 | Every decision recorded | ☐ |
| E3 | Specification approved by the CA | ☐ |
| E4 | Golden cases approved | ☐ |
| E5 | `CA_REVIEWER` approval with scope `RELEASE` | ☐ |
| E6 | Owner instruction to begin Phase 9B | ☐ |

## F. Sign-off (to be completed by the CA only)

- Reviewer name / membership or ID: ______________________
- Date and time (IST): ______________________
- Signature: ______________________
- Comments: ________________________________________

*No field above was filled by the drafter.*
