# Phase 9A.3 revision log — approved-for-review scope and fixture corrections

Prepared 23 November 2026. Documentation and candidate-fixture changes only. No statutory calculation code, rule, live release,
synthetic-release change or push. No CA approval is recorded and every formal approval field in `SALARY_CA_DECISION_REGISTER.md` and in
the review pack is still blank. Working design: the reviewed P1 to P6 recommendations and the Q16 scope recommendations supplied in the
brief; they are the drafter's implementation of that design, not a CA decision.

## 1. P1 to P6

| Item | What was done | Where |
| --- | --- | --- |
| P1 | One authoritative employer-level classification (`employerCategory`); the case-level government flag was removed from the specification and from SAL-C10 | specification 3.1, 3.2; all 16 fixtures (`employers[].employer_category`) |
| P2 | Closed enum `CENTRAL_GOVERNMENT`, `STATE_GOVERNMENT`, `PSU`, `PRIVATE`, `OTHER`, `UNKNOWN`. Section 16(ii) eligibility is derived from `SAL.EA.ELIGIBLE_EMPLOYER_CATEGORIES` (central and state government only). `UNKNOWN` blocks only when the regime is old and an allowance is received. Synthetic fixtures use `PRIVATE` for "Pvt Ltd" employers and `CENTRAL_GOVERNMENT` for SAL-C10, with basis `SYNTHETIC_TEST_ASSUMPTION` | specification 3.2, 5.7, 9; manifest parameter; SAL-C10 `derived_facts` |
| P3 | `SAL.*` identifiers throughout; `SALARY.*` is kept only for line codes | all fixtures; specification section 12 |
| P4 | Per-provision labels `VERIFIED_ARCHIVED` / `DRAFTER_UNVERIFIED` / `NOT_ARCHIVED_BLOCKED`, copied from the register with a `register_row` and `blocked_by`. **No label was upgraded**: all provisions stay `DRAFTER_UNVERIFIED`; the only parameter without a value (`SAL.HRA.METRO_CITIES`) is `NOT_ARCHIVED_BLOCKED` | fixtures `legal_provisions[]`, `parameters_used` |
| P5 | Each step carries `provisions[]` (several where needed, for example gross salary with a perquisite), `parameter_ids[]` and `verification` | fixtures `computation_steps[]` |
| P6 | `fixture_format_version: candidate-2` plus a `candidate_2_changes` list | all 16 fixtures |

## 2. Q16 specification revisions

Implemented in `SALARY_SUPPORTED_SCOPE.md` and the specification (new columns: effect and code; new vocabulary TRACKED and effects
BLOCKS / WARNS / ROUTED / NONE).

| Item | Revision |
| --- | --- |
| S-04 | Allowance stays taxable when the deduction is unavailable; warning only; no automatic block (block only for `UNKNOWN` under the old regime) |
| S-05 | Period-based HRA; mandatory 12-month condition removed; months derived from dates; owner-occupier or no rent: exemption nil, HRA taxed, warning |
| S-06 | Multiple employers, including overlapping periods, as separate records with one aggregate standard deduction; overlap is a warning |
| S-07, S-08 | Evidence and exemption limitations preserved (a claimed exemption still blocks) |
| D-02 | No longer an AY 2026-27 blocker; tracked for the following tax year; `PERQUISITE_THRESHOLD_UNRESOLVED` withdrawn for this year |
| D-06 | Clarified as a product-scope deferral, not a statement that all s.10(14) allowances are disallowed |
| D-09 | Split into D-09a part-year (occupancy differs from employment), D-09b sequential residences, D-09c concurrent residences, D-09d related-party evidence (warning only) |
| D-11 | Ordinary periodic employer pension moved to IN (S-11); commutation and complex treatment remain deferred |
| D-12 | Arrears and advance salary moved to IN (S-12); section 89 relief is separate (D-15, routed, warning) |
| D-13 | Withdrawn (duplicated S-06) |
| U-01 | Split: U-01a foreign-source salary and residency; U-01b currency conversion and tax-equalisation |
| U-02 | Case-level ITR-1 eligibility condition; does not block the salary figure |
| U-03 | Family pension routed to other sources, warning, no block |

Blocking rule restated: an item blocks only when it is outside what the release can compute, its presence could change the salary
figure, and the table gives no safe default. Taxable-but-non-deductible allowances, other-head income and downstream relief never block.
New codes: `EMPLOYER_CATEGORY_UNKNOWN` (B), `HRA_RENT_ALLOCATION_UNRESOLVED` (B), `HRA_EXEMPTION_NOT_ADMISSIBLE` (W),
`HRA_RELATED_PARTY_EVIDENCE_REQUIRED` (W), `SECTION_89_RELIEF_NOT_COMPUTED` (W), `FAMILY_PENSION_ROUTED_TO_OTHER_SOURCES` (W);
`EMPLOYMENT_PERIODS_OVERLAP` moved from blocker to warning.

## 3. B-04: Notification No. 133/2025

Recorded in `SALARY_LEGAL_SOURCE_REGISTER.md` section 4.1 and in `PROPOSED_SALARY_RELEASE_MANIFEST.yml` as `NOTIF-133-2025`, status
`IDENTIFIED_NOT_ARCHIVED`: G.S.R. 555(E), 18 August 2025, rules 3C and 3D, linked to Finance Act 2025 section 9 (commencement
1 April 2026, `VERIFIED_ARCHIVED`). The identification comes from the brief and was not checked against any copy. Hash, bytes,
retrieval time, identity check and CA source confirmation are blank. The ₹4 lakh and ₹8 lakh amounts are noted as "mentioned in the
brief", not attached to any parameter, not used by any fixture, and expressly not operative for AY 2026-27. The subject matter of
rules 3C and 3D is not stated because the drafter has not read them.

## 4. Fixture transformation (D2, D3, D4)

A one-off script in the scratchpad (not committed) converted the 16 files in place. It refuses to write a file if
`expected_output`, `status` or `review` would change. Structural changes: version field; `employer_category` and basis on every
employer; `taxpayer_facts` removed (SAL-C10) and replaced by employer-level category plus a `derived_facts` eligibility check; `SAL.*`
parameters listing exactly the parameters each computed case uses (parameters a case does not use were removed; blocked cases list none
and carry a note); provision objects with labels; step provisions and parameter ids; HRA facts rebuilt as `occupancy_periods[]`
(`months_derived` equals the earlier "12" for SAL-C05 and SAL-C06); SAL-C04 and SAL-C10 edge-condition text aligned to the revised scope.

Judgement calls to confirm: (a) in SAL-C07 and SAL-C16 the occupancy dates were set to the employment period (the earlier files gave
no dates; this is the restricted scope's structural default, not a source fact); (b) the synthetic categories in (P2) are test
assumptions, not facts; (c) removing unused parameters from fixtures follows the Phase 9A.2 plan, which is stricter than "add all".

## 5. Verification (read-only audit, run on the converted files)

| Check | Result |
| --- | --- |
| Parse all 16 candidates | 16 of 16 parse |
| Independent recomputation of the 13 computed amounts (separate code, integer paise, reading parameters and categories from the fixture itself) | 13 of 13 equal the expected amounts: 725000.00, 750000.00, 0.00, 880000.00, 800000.00, 1450000.00, 925000.00, 647600.00, 625000.00, 785000.00, 885000.00, 825000.00, 850000.00 |
| `expected_output` identical to the committed (`HEAD`) version | 16 of 16 identical |
| The three blocked cases (SAL-C14, C15, C16) | still have no amount and no lines; each still blocks under the revised scope (D-03, D-08, mandatory HRA fact missing) |
| PAN-shaped values | none |
| All statuses `UNAPPROVED_CANDIDATE`, approval `NOT_REVIEWED`, reviewer `null`, review block unchanged | 16 of 16 |
| No provision or parameter labelled `VERIFIED_ARCHIVED` | confirmed |
| Every step provision is listed in `legal_provisions`; every step parameter id is in `parameters_used`; every listed parameter is used by a step | confirmed |
| No legacy `SALARY.*` parameter id, no case-level government flag, no legacy status text | confirmed |
| Fixtures still outside `packages/qa-fixtures/cases` | confirmed (no file under that path was touched) |

## 6. New open points for the CA (not decisions)

| ID | Point |
| --- | --- |
| N-1 | Rent allocation for a residence shared by overlapping employments (6.3): how rent is divided, and whether the rule 2A "salary" for each employment is its own |
| N-2 | Whether Notification 133/2025 or rules 3C and 3D have any effect for FY 2025-26; the notification's actual subject matter and amounts (read from the bytes) |
| N-3 | Whether `PSU` employees can qualify for s.16(ii); the mapping is the working design and rests on the unarchived Act (B-01, Q6) |
| N-4 | Whether an owner-occupier or no-rent HRA claim should only warn (as designed) or be treated as a data error needing the taxpayer's confirmation |
| N-5 | Candidate cases to add after approval: overlapping employers, ordinary periodic pension, arrears and advance salary, entertainment allowance for each non-government category, part-year HRA, owner-occupied HRA |

## 7. What was not done
No fixture was promoted; nothing was moved to `packages/qa-fixtures`; no CA decision, approver or date was entered; Q1 stays open;
TAX-003A is not complete; the synthetic release and every rule file are untouched; nothing was retrieved or executed; nothing was pushed.
