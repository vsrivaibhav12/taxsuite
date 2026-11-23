# CA review pack — salary specification, AY 2026-27

Status: **PREPARED FOR REVIEW. NO DECISION IS RECORDED.** Every "CA decision" and approval field is blank and must be completed by the CA reviewer in
`SALARY_CA_DECISION_REGISTER.md`, not here. The "proposed interpretation" in each entry is the drafter's suggestion, **unapproved**, and it is
`DRAFTER_UNVERIFIED` (the source bytes are not held; `SOURCE_HIERARCHY.md` ranks AI memory last and never as the sole authority for a rule).

Read first: `SOURCE_ACQUISITION_READINESS.md` (what can be retrieved and how), `SALARY_LEGAL_SOURCE_REGISTER.md` (blockers B-01 to B-09),
`SALARY_COMPUTATION_SPECIFICATION.md`, `SALARY_SUPPORTED_SCOPE.md`.

**Archived material that applies to this pack** (the only items held): Finance Act 2025, SHA-256 `6eb45d58…42dd6`, read for the findings in register section 3.1
(no amendment to ss.15, 16, 17(1), 17(3), 10(13A), 10(5), 10(10), 10(10AA), 10(14), 57, 115BAC(2); s.17(2) limits become "as may be prescribed" from 1 April 2026; s.115BAC(1A)(iii) slab table from AY 2026-27);
Notification 45/2026, SHA-256 `b7ca15d6…11964` (filing-form rules only). Entries below say "FA 2025" for the former.

## Dependency order

Decide in this order; a later group depends on the earlier ones.

| Group | Subject | Decisions | Depends on |
| --- | --- | --- | --- |
| A | Legal framework and section 115BAC | Q1, Q2, Q12 | — (Q1 gates everything) |
| B | Salary inclusions and perquisites | Q5 | A |
| C | Section 10 exemptions and rules | Q6, Q7, Q8, Q9, Q11 | A |
| D | Section 16 deductions | Q4, Q10 | A, C (Q6) |
| E | Multiple employers | Q3 | D (Q4) |
| F | Form 16 reconciliation and rounding | Q13, Q14 | A–E |
| G | Supported scope and release governance | Q15, Q16 | A–F |
| H | Phase 9A.4 design decisions (N-1 to N-4) | Q17, Q18, Q19, Q20 | A–G (Q19 depends on B-01) |

---

## Group A — Legal framework and section 115BAC

### Q1 — Retrieval route for the missing sources
- **Question.** By what permitted route are B-01 to B-09 to be obtained, and may `fetch_official_sources.py` be run unchanged or the documents be downloaded manually from an official host?
- **Archived now.** Finance Act 2025 (obtained from e-Gazette by a manual retrieval); Notification 45/2026.
- **Missing.** B-01 to B-09 (all not retrieved).
- **Current draft interpretation.** No retrieval is attempted without the CA's approval; the script's behaviour is documented in `SOURCE_ACQUISITION_READINESS.md` (GET only, no circumvention, no id filter, wrong 1961 Act edition configured).
- **Proposed (unapproved).** Run nothing automated until the CA approves; owner downloads each named document manually from an official host, records hash, IST timestamp and identity check; treat HTTP 403 as final for automated access.
- **Possible consequence.** Until sources arrive, no rule can be written, no statement can become `VERIFIED_ARCHIVED`, and Phase 9B cannot start.
- **CA decision:** ________________________________________
- **Approved by (name / ID):** ________________  **Date:** __________

### Q2 — What section 115BAC(2) disallows
- **Question.** What exactly does section 115BAC(2) disallow for AY 2026-27, and what are its exceptions (especially within s.10(14))?
- **Archived now.** FA 2025: no amendment to the s.115BAC(2) conditions was found; clause 25 only adds the slab table to s.115BAC(1A).
- **Missing.** B-01 (the Act text).
- **Current draft interpretation.** The new regime disallows s.10(5), s.10(13A), most of s.10(14) and s.16 other than s.16(ia); retirement exemptions (gratuity, leave encashment, VRS, commuted pension) remain available. All `DRAFTER_UNVERIFIED`.
- **Proposed (unapproved).** Keep the disallowed list as release data copied from the enacted text, not as code.
- **Possible consequence.** Drives regime availability of HRA, LTA, allowances, entertainment allowance and professional tax; SAL-C07, C09 depend on it.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q12 — Carrier of the final-return regime
- **Question.** Is the existing `REGIME_PREFERENCE` election the taxpayer's final-return regime for salary computation, and how is an opt-out of the default new regime recorded?
- **Archived now.** FA 2025 (slab table only).
- **Missing.** B-01, B-06 (regime declaration and circulars).
- **Current draft interpretation.** `selectedRegime` is a taxpayer input; the employer's TDS regime is evidence only.
- **Proposed (unapproved).** Reuse the election with an explicit "final return" confirmation before a statutory run.
- **Possible consequence.** A schema addition to the election; a run without a confirmed regime blocks (`REGIME_NOT_SELECTED`).
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

## Group B — Salary inclusions and perquisites

### Q5 — Perquisite clauses and prescribed limits
- **Question.** Is `17(2)(iv)` the clause for an obligation of the employee discharged by the employer, and `17(2)(vi)` for specified securities? Which notification prescribes the two amounts that became "as may be prescribed" from 1 April 2026, and what changed in rule 3?
- **Archived now.** FA 2025 clause 9: two monetary limits in s.17(2) replaced by "such amount as may be prescribed", with effect from 1 April 2026 (`VERIFIED_ARCHIVED`).
- **Missing.** B-01, B-04, B-05.
- **Current draft interpretation.** Only 17(2)(iv) with an evidenced amount is supported (SAL-C11); all other perquisites are deferred and block (scope D-01). The two limits that become "as may be prescribed" from 1 April 2026 are tracked for the following tax year and are not an AY 2026-27 blocker (scope D-02; `PERQUISITE_THRESHOLD_UNRESOLVED` withdrawn for this AY). Notification 133/2025 is identified in the register, not archived (N-2)
- **Proposed (unapproved).** Keep that boundary until B-04 is identified and archived.
- **Possible consequence.** Fixture SAL-C11 and SAL-C14 depend on the clause letters; a wrong letter changes citations, not amounts.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

## Group C — Section 10 exemptions and associated rules

### Q6 — Meaning of "salary" for rule 2A and for section 16(ii)
- **Question.** For rule 2A, is "salary" basic plus dearness allowance forming part of retirement benefits plus commission on turnover? For s.16(ii), is "salary exclusive of any allowance, benefit or other perquisite" equal to basic salary?
- **Archived now.** None (FA 2025 does not touch these provisions).
- **Missing.** B-01, B-05.
- **Current draft interpretation.** Rule 2A base = basic + DA forming part + turnover commission; EA base = basic.
- **Proposed (unapproved).** As drafted.
- **Possible consequence.** Changes the HRA limbs (SAL-C05, C06, C07) and the EA limb (SAL-C10). The candidate cases use DA = 0 so they are insensitive to the DA inclusion, but not to the base.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q7 — HRA restriction for the first release
- **Question.** Is period-based HRA acceptable: one residence per employment, occupancy period equal to the employment period, months derived from dates (no mandatory 12), tenant not owner; with part-year within a longer employment, sequential and concurrent residences deferred?
- **Archived now.** None.
- **Missing.** B-05.
- **Current draft interpretation.** Restricted release (scope S-05; D-09a to D-09d). Owner-occupied or no rent paid: exemption nil, HRA taxed, warning.
- **Proposed (unapproved).** Accept.
- **Possible consequence.** Part-year, sequential and concurrent patterns block (`HRA_FACTS_INCOMPLETE_OR_UNSUPPORTED`); related-party rent only warns.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q8 — Rule 2A parameters and metro list
- **Question.** What are the percentages (50% metro, 40% other, 10% of salary) and the exact list of metro cities for AY 2026-27?
- **Archived now.** None.
- **Missing.** B-05 (rule 2A as amended).
- **Current draft interpretation.** 50 / 40 / 10; the city list is deliberately **not** proposed (manifest parameter `SAL.HRA.METRO_CITIES` = `TO_BE_SUPPLIED_BY_CA`).
- **Proposed (unapproved).** Values and list copied from the rule text.
- **Possible consequence.** SAL-C05, C06 results depend on the percentages; the city class decides the limb.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q9 — Landlord PAN
- **Question.** At what annual rent is a landlord PAN required, and does its absence block or only warn?
- **Archived now.** None.
- **Missing.** B-06.
- **Current draft interpretation.** Warning `LANDLORD_PAN_MISSING`, not a blocker.
- **Proposed (unapproved).** Warn; never block.
- **Possible consequence.** Evidence checklist item; no effect on amounts.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q11 — Section 10(14) and rule 2BB allowances
- **Question.** Do all allowance claims stay deferred and blocking, including those that remain available under the new regime?
- **Archived now.** FA 2025: no amendment to s.10(14).
- **Missing.** B-01, B-05.
- **Current draft interpretation.** Deferred (scope D-06); any claim blocks.
- **Proposed (unapproved).** Defer.
- **Possible consequence.** Taxpayers with such allowances cannot get a salary figure in the first release.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

## Group D — Section 16 deductions

### Q4 — Standard deduction amounts and the base of the cap
- **Question.** What are the standard-deduction amounts for both regimes in AY 2026-27, and against what is the cap tested: s.17(1) salary only, salary including perquisites and profits in lieu, salary after exemptions, or after the other s.16 deductions?
- **Archived now.** FA 2025: no amendment to s.16; clause 25 sets the new-regime slab table only.
- **Missing.** B-01, B-02, B-03.
- **Current draft interpretation.** Old ₹50,000, new ₹75,000; cap tested against salary after exemptions (and before EA and PT).
- **Proposed (unapproved).** As drafted.
- **Possible consequence.** The amounts affect every candidate case; the base affects SAL-C03 and the boundary behaviour only (SAL-C12 is unaffected because both bases exceed the cap).
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q10 — Tax on employment
- **Question.** Is there a ceiling (article 276) the engine should apply, and is "paid by the assessee during the year" the test even when the employer deducts it?
- **Archived now.** None.
- **Missing.** B-01.
- **Current draft interpretation.** Deduct the tax paid as recorded; no ceiling is computed by the engine.
- **Proposed (unapproved).** Add a ceiling only if the CA states one.
- **Possible consequence.** The existing synthetic release caps professional tax with a parameter; the statutory release would not unless instructed.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

## Group E — Multiple employers

### Q3 — Aggregate standard deduction and overlapping employments
- **Question.** Is one standard deduction applied to the aggregate of the year's salary across employers? How are overlapping (concurrent) employments treated?
- **Archived now.** None.
- **Missing.** B-01.
- **Current draft interpretation.** One deduction on the aggregate; sequential (SAL-C04) and overlapping periods supported as separate employer records, overlap reported as a warning (working design, Phase 9A.3; no overlap candidate yet).
- **Proposed (unapproved).** As drafted; warn when the employers' Form 16 deductions sum above the maximum.
- **Possible consequence.** Prevents over-deduction of 50,000 in SAL-C04. If the CA rejects overlap support, `EMPLOYMENT_PERIODS_OVERLAP` returns as a blocker. Shared-residence rent allocation is a new point (N-1).
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

## Group F — Form 16 reconciliation and rounding

### Q13 — Rounding
- **Question.** Does any statutory rounding apply inside the salary head, with rounding of total income (s.288A) left to the later milestone?
- **Archived now.** None.
- **Missing.** B-08 (closed by B-01).
- **Current draft interpretation.** None inside the head; two-decimal exact arithmetic; a non-terminating result would block for a rule.
- **Proposed (unapproved).** Confirm.
- **Possible consequence.** No rounding step in the salary module.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q14 — Reconciliation tolerance
- **Question.** Compare Form 16 with computed values to the exact paise or with a tolerance, and which differences warn?
- **Archived now.** None (no Form 16 sample is held; the parser is synthetic-only).
- **Missing.** B-09.
- **Current draft interpretation.** Exact paise; every difference is reported and none changes a computed value.
- **Proposed (unapproved).** As drafted.
- **Possible consequence.** Warning volume; no effect on amounts.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

## Group G — Supported scope and release governance

### Q15 — Release structure and reviewers
- **Question.** One salary release (`SALARY-RL-001`) or several? Who signs as `CA_REVIEWER` with scope `RELEASE`?
- **Archived now.** The release mechanism itself (`docs/WAVE2_RULE_RELEASES.md`); no statutory release exists.
- **Missing.** Named reviewer identity.
- **Current draft interpretation.** One release, proposed manifest outside `packages/tax-rules/releases/`.
- **Proposed (unapproved).** As drafted.
- **Possible consequence.** Determines how corrections are issued (a new release each time, R7).
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q16 — Supported scope
- **Question.** Is the revised classification of every component approved (IN, RESTRICTED, DEFERRED, UNSUPPORTED, TRACKED), with only items that could change the salary figure blocking it?
- **Archived now.** FA 2025 (limits in s.17(2)).
- **Missing.** Sources behind each deferred item (B-04, B-05, B-07).
- **Current draft interpretation.** `SALARY_SUPPORTED_SCOPE.md`.
- **Proposed (unapproved).** Approve the revised `SALARY_SUPPORTED_SCOPE.md` (Phase 9A.3: S-04 to S-12, D-02, D-06, D-09a to D-09d, D-11, D-15, U-01a/b, U-02, U-03; D-13 withdrawn).
- **Possible consequence.** Defines what Phase 9B implements and what it must refuse.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

---

## Group H — Phase 9A.4 design decisions

### Q17 — HRA across overlapping employments (N-1)
- **Question.** For overlapping or concurrent employments, is HRA computed once per residence-occupation period at taxpayer level (aggregate HRA received, aggregate rule 2A salary, rent counted once)? What applies when only one concurrent employer pays HRA? May sequential residences be separate calculation periods?
- **Archived now.** None (rule 2A not archived).
- **Missing.** B-01, B-05.
- **Current draft interpretation.** Option A in `SALARY_DESIGN_DECISIONS_9A4.md` section 1: aggregate HRA received, aggregate rule 2A salary for the period, rent once; no employer-wise rent split; sequential and concurrent residences deferred (D-09b, D-09c).
- **Proposed (unapproved).** Option A, with the sub-question (does an employer that pays no HRA add its salary to the rule 2A salary?) answered from the text of rule 2A.
- **Possible consequence.** SAL-C18 (660000.00), SAL-C19 (670000.00; 650000.00 under the alternative sub-option), SAL-C20 (blocked until sequential residences are admitted).
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q18 — Notification 133/2025 and the section 17(2) limits (N-2)
- **Question.** Do the pre-amendment thresholds in section 17(2) remain the AY 2026-27 treatment, with Notification 133/2025 (rules 3C and 3D) relevant from the following tax year?
- **Archived now.** Finance Act 2025 section 9: the amendment commences 1 April 2026 (`VERIFIED_ARCHIVED`); the replaced words ("fifty thousand rupees", "two lakh rupees") are visible there.
- **Missing.** The notification bytes (B-04, `IDENTIFIED_NOT_ARCHIVED`).
- **Current draft interpretation.** Retain the pre-amendment thresholds for AY 2026-27; track the notification for the following year; no fixture applies either threshold.
- **Proposed (unapproved).** As drafted; record the notification's own commencement once read from the bytes.
- **Possible consequence.** None on the current 28 candidates; fixes what B-04 must supply.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q19 — PSU eligibility for the entertainment allowance (N-3)
- **Question.** Is a PSU employee eligible under the statutory wording of section 16(ii), given that the ITR-1 validation rules 57 and 58 recognise Central Government, State Government and PSU employees?
- **Archived now.** The validation rules PDF (read, not identity- or CA-confirmed). The Act's text is not archived.
- **Missing.** B-01.
- **Current draft interpretation.** Working mapping: Central Government and State Government only (`SAL.EA.ELIGIBLE_EMPLOYER_CATEGORIES`, `DRAFTER_UNVERIFIED`). The validation utility is technical validation and does not control the meaning of law (R4).
- **Proposed (unapproved).** No settlement. The CA reads s.16(ii) from B-01, decides, and records whether the Act and the validation utility agree; any difference is raised, not reconciled silently.
- **Possible consequence.** SAL-C26 changes by 5000.00 (730000.00 to 725000.00) if PSU is eligible; also the pensioner categories (PE, PESG, PEPS) are not yet mapped.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

### Q20 — HRA without actual rent (N-4)
- **Question.** Confirm that, where no rent is paid or the taxpayer owns the residence, the exemption is nil, the full HRA is taxable, a warning is raised and the salary is not blocked, with a review warning where employer evidence conflicts.
- **Archived now.** None.
- **Missing.** B-01, B-05.
- **Current draft interpretation.** As stated (scope S-05).
- **Proposed (unapproved).** Confirm as drafted.
- **Possible consequence.** SAL-C21 and SAL-C22 compute (750000.00 and 550000.00); if the CA wants a block, they become blocked cases.
- **CA decision:** ________________________________________
- **Approved by / Date:** ________________  __________

---

## Golden-case independent recalculation checklist

Inspection of `candidate-fixtures/SAL-C01.json … SAL-C28.json` (Phase 9A.4 extends the original 16 with SAL-C17 to SAL-C28; the audit is read-only and was run on Node 26.13.0):

| Check | Result |
| --- | --- |
| All synthetic | Yes: employers are named "Synthetic …"; no PAN-shaped value in any file; inputs are invented |
| All `UNAPPROVED_CANDIDATE` | Yes, 28 of 28; reviewer fields are `null` and approval status is `NOT_REVIEWED` |
| Inputs and outputs reproducible | Yes. A separate recomputation from each fixture's own inputs (different code path, integer paise) reproduces the expected salary income for all 23 computed cases, including the original 13 whose amounts are unchanged; all 28 fixtures parse; the five blocked cases (C14, C15, C16, C20, C27) correctly have no figure |
| Visible calculation breakdown | Yes: every case has numbered steps with description, formula, operands and result, in the fixture and in the register |
| Each formula points to a provision | **Yes (candidate-2, Phase 9A.3).** Every step carries `provisions[]` (several where needed), `parameter_ids[]` and a verification label; every cited provision is listed in `legal_provisions` |
| Unverified assumptions visible | **Yes (candidate-2).** Every parameter used appears under `SAL.*` ids with value, provision, source id, label and blockers; every provision carries `DRAFTER_UNVERIFIED` (none upgraded) and its register row; unused parameters are no longer listed |

Recalculation column. "Yes" means the CA must recompute the figure independently from the inputs before the case can move beyond `UNAPPROVED_CANDIDATE`. "Confirm behaviour" means there is no amount: the CA confirms that the case must block and why.
The last column lists the unverified items a different CA answer would change.

| Case | Needs independent CA recalculation | Result drafted | Depends on unverified | A different CA answer would change |
| --- | --- | --- | --- | --- |
| SAL-C01 | Yes | 725000.00 | new-regime standard deduction (B-02) | the amount |
| SAL-C02 | Yes | 750000.00 | old-regime standard deduction (B-01/B-03) | the amount |
| SAL-C03 | Yes (boundary) | 0.00 | cap and its base (Q4) | the result if the base changes |
| SAL-C04 | Yes | 880000.00 | single deduction on aggregate (Q3), old SD | the amount and the warning |
| SAL-C05 | Yes | 800000.00 | rule 2A base and percentages (Q6, Q8), old SD | the HRA limb and result |
| SAL-C06 | Yes | 1450000.00 | rule 2A base, metro list and percentage (Q6, Q8) | the HRA limb and result |
| SAL-C07 | Yes | 925000.00 | s.115BAC(2) exclusion of HRA (Q2), new SD | the result (and whether the employer exemption is inadmissible) |
| SAL-C08 | Yes | 647600.00 | s.16(iii) as paid, no ceiling (Q10), old SD | the amount if a ceiling applies |
| SAL-C09 | Yes | 625000.00 | s.115BAC(2) exclusion of s.16(iii) (Q2), new SD | the amount |
| SAL-C10 | Yes | 785000.00 | EA limbs and base (Q6), government employer, old SD | the EA limb and result |
| SAL-C11 | Yes | 885000.00 | clause 17(2)(iv) and its treatment (Q5), new SD | the citation; the amount if valuation differs |
| SAL-C12 | Yes | 825000.00 | 17(3)(i) inclusion; SD base (Q4); new SD | the result only if the cap base changes the deduction (it does not here) |
| SAL-C13 | Yes | 850000.00 | exclusion of other income from salary; old SD | the amount only if the CA rules it is salary |
| SAL-C14 | Confirm behaviour (no amount) | BLOCKED | clause 17(2)(vi) and the deferral (Q5, Q16) | whether the case computes |
| SAL-C15 | Confirm behaviour (no amount) | BLOCKED | deferral of s.10(10AA) (Q16) | whether the case computes |
| SAL-C16 | Confirm behaviour (no amount) | BLOCKED | HRA facts required, never defaulted (Q7) | whether the case computes |
| SAL-C17 | Yes | 750000.00 | overlap handling and one aggregate deduction (Q3, Q4), old SD | the amount and the warnings |
| SAL-C18 | Yes | 660000.00 | aggregate HRA method (Q17), rule 2A base and percentages (Q6, Q8), old SD | the HRA limb and result |
| SAL-C19 | Yes | 670000.00 | aggregate rule 2A salary when one employer pays HRA (Q17), percentages (Q8) | the result (650000.00 under the alternative sub-option) |
| SAL-C20 | Confirm behaviour (no amount) | BLOCKED | sequential residences deferred (Q17, scope D-09b) | whether the case computes |
| SAL-C21 | Yes | 750000.00 | no exemption, full HRA taxable, warning (Q20) | whether it computes or blocks |
| SAL-C22 | Yes | 550000.00 | no rent paid, conflicting Form 16 evidence, review warning (Q20) | whether it computes or blocks |
| SAL-C23 | Yes | 300000.00 | period-based HRA for six months (Q7), percentages (Q8), no proration of the standard deduction (Q4) | the HRA limb and result |
| SAL-C24 | Yes | 315000.00 | periodic pension taxed as salary, deduction on salary plus pension (scope S-11; Q4) | the amount |
| SAL-C25 | Yes | 675000.00 | arrears and advance salary taxed in the year of receipt (scope S-12) | the amount |
| SAL-C26 | Yes | 730000.00 | PSU not eligible under the working mapping (Q19) | the EA deduction (5000.00; result 725000.00 if PSU is eligible) |
| SAL-C27 | Confirm behaviour (no amount) | BLOCKED | UNKNOWN category blocks under the old regime (Q19, scope S-04) | whether the case computes |
| SAL-C28 | Yes | 670000.00 | private employer not eligible for the allowance deduction (scope S-04) | the amount |

## Documentation defects found (D1 to D4; all corrected by Phase 9A.3)

| ID | Defect | Treatment |
| --- | --- | --- |
| D1 | `SALARY_LEGAL_SOURCE_REGISTER.md` section 3.1 listed the section 10 clauses amended by Finance Act 2025 incompletely ((4D), (4E), (4F), (4H), (10D), (12BA)); the archived text also amends (23FE), (34B) and (50). The conclusion (no salary exemption clause is amended) is unchanged. | **Corrected** in the register (list completed). No legal interpretation changed. |
| D2 | The government-employer flag was held at case level and per employer in the specification and at case level in SAL-C10. | **Corrected in Phase 9A.3:** one authoritative per-employer `employerCategory` (`CENTRAL_GOVERNMENT`, `STATE_GOVERNMENT`, `PSU`, `PRIVATE`, `OTHER`, `UNKNOWN`); no case-level flag; eligibility derived from `SAL.EA.ELIGIBLE_EMPLOYER_CATEGORIES`. No legal interpretation was changed beyond the reviewed P2 mapping, which awaits CA approval. |
| D3 | `parameters_used` omitted parameters, per-provision status was a pointer and steps carried no provisions. | **Corrected in Phase 9A.3** (fixtures `candidate-2`): all parameters used are listed, per-provision labels copied from the register without upgrade, per-step provisions and parameter ids. |
| D4 | Parameter ids in fixtures (`SALARY.*`) differed from the specification and manifest (`SAL.*`). | **Corrected in Phase 9A.3:** all fixtures use `SAL.*`. |

## Remaining dependencies before Phase 9B may start

1. **CA decision on Q1**, then the owner retrieves or supplies B-01 (with a CA note on which edition and date it reflects), B-02, B-04 (after the notification is identified), B-05 (with a dated consolidation of rules 2A, 2B, 2BB, 3), B-06 and, for the deferred items only, B-03, B-07 and B-09.
2. **Bytes, hashes and manifest entries** for each, entered per `SALARY_LEGAL_SOURCE_REGISTER.md` section 7; only then may statements change from `DRAFTER_UNVERIFIED` to `VERIFIED_ARCHIVED`.
3. **CA decisions Q2 to Q20** recorded in `SALARY_CA_DECISION_REGISTER.md`, in the dependency order above.
4. **Independent recalculation** of the 13 computed candidates by the CA, with differences resolved by correcting the case or the specification, never by editing the CA's figure.
5. **Fixture revision (D2, D3, D4)** applied in Phase 9A.3 as `candidate-2`; the CA still approves P1 to P6 and re-confirms the fixtures during recalculation
6. **Approved golden fixtures** moved into `packages/qa-fixtures/cases` through the existing status ladder (`DRAFT → ANONYMISED → CA_VERIFIED → APPROVED`).
7. **Release gate** satisfied in `SALARY_CA_DECISION_REGISTER.md` section 5: every source closed, every decision decided, the specification approved, the golden cases approved, and a `CA_REVIEWER` approval with scope `RELEASE`.
8. **Not yet scheduled, but required later:** a snapshot payload addition for per-employer salary components (new schema version; old snapshots stay readable), and authorised genuine Form 16 samples gated by OPS-001 before the parser is claimed to support any official layout.
