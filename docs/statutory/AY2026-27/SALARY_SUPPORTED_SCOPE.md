# Salary — supported scope of the first statutory release (AY 2026-27)

Status: **PROPOSED FOR CA APPROVAL (revised in Phase 9A.3).** Working design: the reviewed Q16 scope recommendations. No CA approval
is recorded; the approval fields in `SALARY_CA_DECISION_REGISTER.md` stay blank. Nothing here is law, and every provision statement is
`DRAFTER_UNVERIFIED` unless `SALARY_LEGAL_SOURCE_REGISTER.md` says `VERIFIED_ARCHIVED`.

The first release is deliberately narrow, but it blocks only where an unsupported item **could change the salary figure**. A case must
never receive an apparently complete salary figure when such an item is present; equally, a figure that is computable must not be
withheld because of something that does not alter it.

## Vocabulary

Classification:

- **IN** — included in the initial release.
- **RESTRICTED** — included with the stated restrictions; outside them the effect in the last column applies.
- **DEFERRED** — product scope: a later release may add it. This is a statement about what the product implements, **not** a statement
  that the item is legally unavailable.
- **UNSUPPORTED** — not planned; needs a specification first.
- **TRACKED** — not an AY 2026-27 salary item; recorded so that it is not lost for a later year.

Effect when the item is encountered ("encountering" means: entered by the preparer, present in employer-reported evidence, or flagged
by an import):

- **BLOCKS** — the salary figure is not produced; the case reports `BLOCKED` with the item. Used only when the item could change the
  salary figure and the release cannot compute it.
- **WARNS** — the figure is produced and a warning code is reported.
- **ROUTED** — the item belongs to another head, a case-level eligibility check or a later tax-computation feature; it is reported
  and routed, and the salary figure is produced.
- **NONE** — no effect.

## Revised blocking rule

An item blocks the salary computation **only if** all three hold: (1) it is outside what the release can compute; (2) its presence
could change the salary figure (increase or reduce income from salary); (3) the release has no safe default that is stated in this
table. The following never block a computable figure: an allowance that is taxable because the related deduction is unavailable;
income that belongs to another head; and downstream tax relief (for example section 89). Missing mandatory facts still block
(`MISSING_REQUIRED_FACT`); a missing fact is never treated as zero.

## Table

| ID | Component | Class | Restriction / reason | Effect | Code | Candidate case |
| --- | --- | --- | --- | --- | --- | --- |
| S-01 | Basic salary, dearness allowance forming part of salary, bonus, commission, fully taxable allowances (s.17(1)) | IN | Explicit amounts per employer; absent components recorded as absent | BLOCKS when a mandatory fact is missing | `MISSING_REQUIRED_FACT` | SAL-C01, C02 |
| S-02 | Standard deduction s.16(ia), both regimes | IN | Applied once to aggregate salary; amounts from the release | NONE | — | SAL-C01–C04 |
| S-03 | Tax on employment s.16(iii) | IN | Old regime only; amount paid; art. 276 ceiling by CA decision (Q10) | NONE; new regime: not deductible | `PROFESSIONAL_TAX_NOT_DEDUCTIBLE_NEW_REGIME` (W) | SAL-C08, C09 |
| S-04 | Entertainment allowance s.16(ii) | RESTRICTED | Old regime only. The deduction is available only when the employer's category is `CENTRAL_GOVERNMENT` or `STATE_GOVERNMENT`. `PSU`, `PRIVATE` and `OTHER` are not eligible under the working mapping (P2). Whether PSU should be eligible is open (Q19): the official ITR-1 validation rules recognise PSU employees, the statutory wording is not archived. The allowance received is part of gross salary in every case; when the deduction is unavailable (new regime, or an ineligible category) the allowance **stays taxable**, the deduction is nil, and the salary figure is produced. | WARNS (deduction unavailable). BLOCKS only when the regime is old, an allowance is received and the category is `UNKNOWN` (eligibility cannot be settled and would change the figure) | `ENTERTAINMENT_ALLOWANCE_NOT_ALLOWED` (W); `EMPLOYER_CATEGORY_UNKNOWN` (B) | SAL-C10 |
| S-05 | HRA exemption s.10(13A), rule 2A | RESTRICTED | Old regime only. **Period-based and taxpayer-level (Q17 Option A):** one residence-occupation period whose occupancy equals (or lies within the union of) the listed employment periods; months are derived from the dates (1 to 12), not required to be 12. HRA received and rule 2A salary are aggregated across the listed employments and the rent is counted once. City class is a release parameter; the occupant must not own the residence claimed as rented. If the taxpayer owns the residence, or no rent was paid, the exemption is nil, the HRA stays taxable and the figure is produced; conflicting employer evidence adds a review warning (Q20). | BLOCKS only on a missing mandatory fact; otherwise WARNS | `MISSING_REQUIRED_FACT` (B); `HRA_EXEMPTION_NOT_ADMISSIBLE` (W); `HRA_EVIDENCE_CONFLICT_REVIEW_REQUIRED` (W) | SAL-C05, C06, C07, C16, C21, C22, C23 |
| S-06 | Multiple employers, including overlapping periods | RESTRICTED | Each employer is a separate record (own period, components, HRA facts, Form 16 evidence). One standard deduction on the aggregate. Overlap is allowed. Where overlapping employments share one residence, HRA is computed once at taxpayer level (S-05); no employer-wise rent split is used. | WARNS on overlap | `EMPLOYMENT_PERIODS_OVERLAP` (W) | SAL-C04 (sequential); SAL-C17, C18, C19 (overlapping) |
| S-07 | Perquisite s.17(2)(iv): employer-paid obligation of the employee | RESTRICTED | Evidenced amount required; no valuation rule; no exemption or limit is applied. Missing evidence blocks; the item never reduces salary | BLOCKS on missing evidence or any claimed exemption | `MISSING_REQUIRED_FACT`, `SALARY_EXEMPTION_UNSUPPORTED` | SAL-C11 |
| S-08 | Profits in lieu s.17(3)(i): compensation on termination | RESTRICTED | No exemption claimed (claimed amount must be `0.00`); no relief. A claimed exemption would change the figure | BLOCKS if an exemption or relief is claimed | `SALARY_EXEMPTION_UNSUPPORTED` | SAL-C12 |
| S-09 | Form 16 as evidence and reconciliation | IN | Evidence only; never the computed value | NONE | — | SAL-C04, C07, C13 |
| S-10 | Other income reported to the employer for TDS | IN (excluded from salary) | Never added to salary; routed to its own head | ROUTED | `OTHER_INCOME_REPORTED_TO_EMPLOYER_EXCLUDED_FROM_SALARY` (W) | SAL-C13 |
| S-11 | Ordinary periodic pension from an employer or former employer (s.17(1)) | IN | Recorded as an amount per employer and taxed as salary; no commutation. Complex treatment stays in D-11 | NONE | — | — (no candidate yet) |
| S-12 | Salary arrears and advance salary received in the year (s.15, s.17(1)) | IN | Amount received in the year, evidenced; the year in which it relates is recorded. **Relief under section 89 is not part of this item** (see D-15) | NONE | — | — (no candidate yet) |
| D-01 | Perquisites valued under rule 3 (rent-free accommodation, motor car, concessional loans, meals, gifts, etc.) | DEFERRED | Needs rule 3 text and value tables (`B-05`). Includes every perquisite whose taxability depends on a limit | BLOCKS | `SALARY_COMPONENT_UNSUPPORTED` | — |
| D-02 | The two perquisite monetary limits that become "as may be prescribed" from 1 April 2026 (Finance Act 2025 s.9; Notification 133/2025, rules 3C and 3D) | TRACKED | **Not an AY 2026-27 blocker.** The previous year for AY 2026-27 ends before 1 April 2026; applicability is tracked for the following tax year (Q5). The notification's amounts are not applied to AY 2026-27; the proposed AY 2026-27 treatment retains the pre-amendment thresholds in the Act (Q18). Any perquisite that depends on a limit is already outside the release through D-01 | NONE (AY 2026-27) | — (code `PERQUISITE_THRESHOLD_UNRESOLVED` withdrawn for this AY) | — |
| D-03 | Specified securities, sweat equity, ESOP perquisite s.17(2)(vi) | DEFERRED | Valuation and deferral rules; rule 3 | BLOCKS | `SALARY_COMPONENT_UNSUPPORTED` | SAL-C14 |
| D-04 | Employer contributions to recognised provident fund, NPS and superannuation above limits (s.17(2)(vii), 17(1)(viii)) and the matching Chapter VI-A deduction | DEFERRED | Interacts with the deductions milestone; could change the figure | BLOCKS | `SALARY_COMPONENT_UNSUPPORTED` | — |
| D-05 | Leave travel concession s.10(5), rule 2B | DEFERRED | Block-year history | BLOCKS when claimed or reported | `SALARY_EXEMPTION_UNSUPPORTED` | — |
| D-06 | Allowances under s.10(14), rule 2BB | DEFERRED | **Product scope only.** This is not a statement that every s.10(14) allowance is legally disallowed; under s.115BAC(2) some may survive (Q2). Until the CA fixes the list, a claimed or employer-reported s.10(14) exemption could change the figure and is not applied | BLOCKS when claimed or reported, in either regime | `SALARY_EXEMPTION_UNSUPPORTED` | — |
| D-07 | Gratuity s.10(10) | DEFERRED | Limit and coverage conditions | BLOCKS when claimed or reported | `SALARY_EXEMPTION_UNSUPPORTED` | — |
| D-08 | Leave encashment s.10(10AA) | DEFERRED | Notified limit (`B-07`) | BLOCKS | `SALARY_EXEMPTION_UNSUPPORTED` | SAL-C15 |
| D-09a | HRA where the occupancy period differs from the employment period (part-year rent within a longer employment) | DEFERRED | Needs a separately evidenced salary for the occupancy period (rule 2A) | BLOCKS | `HRA_FACTS_INCOMPLETE_OR_UNSUPPORTED` | — |
| D-09b | HRA with sequential residences in one employment | DEFERRED | Needs per-residence period logic. Q17 proposes separate calculation periods if the CA admits them; until then it blocks | BLOCKS | `HRA_FACTS_INCOMPLETE_OR_UNSUPPORTED` | SAL-C20 |
| D-09c | HRA with concurrent residences in one employment | DEFERRED | Needs allocation rules | BLOCKS | `HRA_FACTS_INCOMPLETE_OR_UNSUPPORTED` | — |
| D-09d | Rent paid to a related party (evidence handling) | DEFERRED | Evidence workflow only; it does not change the arithmetic when rent was actually paid | WARNS | `HRA_RELATED_PARTY_EVIDENCE_REQUIRED` (W) | — |
| D-10 | VRS s.10(10C), commuted pension s.10(10A), retrenchment compensation s.10(10B) and other retirement payments | DEFERRED | Conditions and limits | BLOCKS when claimed or reported | `SALARY_EXEMPTION_UNSUPPORTED` | — |
| D-11 | Commutation of pension, annuity conversion and other complex pension treatment (ordinary periodic pension is S-11) | DEFERRED | Commutation interaction | BLOCKS | `SALARY_COMPONENT_UNSUPPORTED` | — |
| D-14 | Profits in lieu other than 17(3)(i) (for example modification of terms, payments from non-recognised funds) | DEFERRED | Interpretation needed | BLOCKS | `SALARY_COMPONENT_UNSUPPORTED` | — |
| D-15 | Relief under section 89 for arrears and advance salary (Form 10E) | DEFERRED | A separate tax-computation feature: it reduces tax, not salary income | ROUTED (figure produced) | `SECTION_89_RELIEF_NOT_COMPUTED` (W) | — |
| U-01a | Foreign-source salary; non-resident or not-ordinarily-resident status as it affects salary | UNSUPPORTED | Outside ITR-1 initial scope. Residency status is also checked at case level (U-02); where foreign-source salary is present the figure could change | BLOCKS when foreign-source salary is present | `SALARY_COMPONENT_UNSUPPORTED` | — |
| U-01b | Salary paid in foreign currency (currency conversion) and tax-equalisation arrangements | UNSUPPORTED | Conversion rules and tax borne by the employer need a specification | BLOCKS | `SALARY_COMPONENT_UNSUPPORTED` | — |
| U-02 | Salary of a person with business or profession income, or any head or condition that excludes ITR-1 | UNSUPPORTED here | **Case-level ITR-1 eligibility condition.** It does not alter the salary arithmetic, so it does not block the salary figure; the case's eligibility and readiness checks decide whether ITR-1 may be used | ROUTED | ITR-1 eligibility blockers (case level) | — |
| U-03 | Family pension | UNSUPPORTED here | Income from other sources, not salary. Routed to the other-sources schedule | ROUTED (figure produced) | `FAMILY_PENSION_ROUTED_TO_OTHER_SOURCES` (W) | — |

Retired identifier: **D-13** (overlapping concurrent employments) duplicated the classification now in S-06 and is withdrawn. Its
CA question (Q3) is answered in the S-06 working design, pending approval.

## Rules that follow from this table

1. **No silent omission.** If any item whose effect is BLOCKS is present, the case yields `BLOCKED` with the list of items and no
   salary figure, even when the other components are fully supported. Items whose effect is WARNS, ROUTED, TRACKED or NONE never
   block.
2. **No automatic admission.** An employer-reported exemption for a section that is not IN or RESTRICTED never reduces salary.
3. **Evidence is not truth.** Form 16 values appear as reconciliation lines.
4. **Taxable by default.** An allowance or HRA for which the deduction or exemption is unavailable stays in gross salary and is
   taxed; the preparer is told through a warning.
5. **Promotion.** A deferred item moves to IN or RESTRICTED only through a new specification, archived sources, CA approval,
   golden cases and a new release; the supported scope is part of the release and is hash-locked with it.
6. **Candidate coverage.** Phase 9A.4 adds SAL-C17 to C28 (overlapping employers, aggregate HRA, a blocked sequential-residence case, owner-occupied and no-rent HRA, a six-month HRA employment, periodic pension, arrears and advance salary, and entertainment allowance for PSU, unknown and private employers). Still without a candidate: `STATE_GOVERNMENT` entertainment allowance (same result as central government), part-year occupancy inside a longer employment (D-09a), related-party rent (D-09d), concurrent residences (D-09c), family pension and the pensioner employer categories.
