# Salary — supported scope of the first statutory release (AY 2026-27)

Status: **PROPOSED FOR CA APPROVAL.** The first release is deliberately narrow. A taxpayer case must never receive an
apparently complete salary computation when an unsupported material component is present.

Classification vocabulary:
- **IN** — included in the initial release.
- **RESTRICTED** — included with the stated restrictions; outside them the case blocks.
- **DEFERRED** — not in the initial release; a later release may add it. Encountering it blocks.
- **UNSUPPORTED** — not planned; encountering it blocks permanently until a specification exists.

"Encountering" means: the component is entered by the preparer, appears in the employer-reported evidence, or is flagged by an
import. A blocker stops the salary figure for the case (`SALARY_COMPONENT_UNSUPPORTED` or `SALARY_EXEMPTION_UNSUPPORTED`).

| ID | Component | Class | Restriction / reason | Blocking code when outside | Candidate case |
| --- | --- | --- | --- | --- | --- |
| S-01 | Basic salary, dearness allowance forming part of salary, bonus, commission, fully taxable allowances (s.17(1)) | IN | Explicit amounts per employer; absent components recorded as absent | `MISSING_REQUIRED_FACT` | SAL-C01, C02 |
| S-02 | Standard deduction s.16(ia), both regimes | IN | Applied once to aggregate salary; amounts from the release | — | SAL-C01–C04 |
| S-03 | Tax on employment s.16(iii) | IN | Old regime only; amount paid; art. 276 ceiling by CA decision | — | SAL-C08, C09 |
| S-04 | Entertainment allowance s.16(ii) | RESTRICTED | Old regime; government employer only | `ENTERTAINMENT_ALLOWANCE_NOT_ALLOWED` (warning, no deduction) | SAL-C10 |
| S-05 | HRA exemption s.10(13A), rule 2A | RESTRICTED | Old regime; one residence; 12 months; city class from release parameter; not owner-occupied | `HRA_FACTS_INCOMPLETE_OR_UNSUPPORTED` | SAL-C05, C06, C07, C16 |
| S-06 | Multiple employers, sequential periods | RESTRICTED | Non-overlapping periods; one standard deduction on the aggregate | `EMPLOYMENT_PERIODS_OVERLAP` | SAL-C04 |
| S-07 | Perquisite s.17(2)(iv): employer-paid obligation of the employee | RESTRICTED | Evidenced amount; no valuation rule | `SALARY_COMPONENT_UNSUPPORTED` | SAL-C11 |
| S-08 | Profits in lieu s.17(3)(i): compensation on termination | RESTRICTED | No exemption claimed; no relief | `SALARY_COMPONENT_UNSUPPORTED` | SAL-C12 |
| S-09 | Form 16 as evidence and reconciliation | IN | Evidence only; never the computed value | — | SAL-C04, C07, C13 |
| S-10 | Other income reported to the employer for TDS | IN (excluded from salary) | Never added to salary; warning | — | SAL-C13 |
| D-01 | Perquisites valued under rule 3 (rent-free accommodation, motor car, concessional loans, meals, gifts, etc.) | DEFERRED | Needs rule 3 text and value tables (`B-05`) | `SALARY_COMPONENT_UNSUPPORTED` | — |
| D-02 | Perquisites subject to the two monetary limits that became "as may be prescribed" from 1 April 2026 | DEFERRED | Prescribed amounts not archived (`B-04`) | `PERQUISITE_THRESHOLD_UNRESOLVED` | — |
| D-03 | Specified securities, sweat equity, ESOP perquisite s.17(2)(vi) | DEFERRED | Valuation and deferral rules; rule 3 | `SALARY_COMPONENT_UNSUPPORTED` | SAL-C14 |
| D-04 | Employer contributions to recognised provident fund, NPS and superannuation above limits (s.17(2)(vii), 17(1)(viii)) and the matching Chapter VI-A deduction | DEFERRED | Interacts with deductions milestone | `SALARY_COMPONENT_UNSUPPORTED` | — |
| D-05 | Leave travel concession s.10(5), rule 2B | DEFERRED | Block-year history | `SALARY_EXEMPTION_UNSUPPORTED` | — |
| D-06 | Allowances under s.10(14), rule 2BB | DEFERRED | Prescribed list and amounts | `SALARY_EXEMPTION_UNSUPPORTED` | — |
| D-07 | Gratuity s.10(10) | DEFERRED | Limit and coverage conditions | `SALARY_EXEMPTION_UNSUPPORTED` | — |
| D-08 | Leave encashment s.10(10AA) | DEFERRED | Notified limit (`B-07`) | `SALARY_EXEMPTION_UNSUPPORTED` | SAL-C15 |
| D-09 | HRA with part-year rent, more than one residence, or rent paid to a related party | DEFERRED | Needs rule 2A period logic | `HRA_FACTS_INCOMPLETE_OR_UNSUPPORTED` | — |
| D-10 | VRS s.10(10C), commuted pension s.10(10A), retrenchment compensation s.10(10B) and other retirement payments | DEFERRED | Conditions and limits | `SALARY_EXEMPTION_UNSUPPORTED` | — |
| D-11 | Pension (employee's own) and annuity beyond recording as taxable salary | DEFERRED | Commutation interaction | `SALARY_COMPONENT_UNSUPPORTED` | — |
| D-12 | Arrears, advance salary and relief under s.89 | DEFERRED | Form 10E | `SALARY_COMPONENT_UNSUPPORTED` | — |
| D-13 | Overlapping (concurrent) employments | DEFERRED | CA decision (Q3) | `EMPLOYMENT_PERIODS_OVERLAP` | — |
| D-14 | Profits in lieu other than 17(3)(i) (for example modification of terms, payments from non-recognised funds) | DEFERRED | Interpretation needed | `SALARY_COMPONENT_UNSUPPORTED` | — |
| U-01 | Salary of a non-resident or foreign-source salary, tax-equalisation arrangements, salary paid in foreign currency | UNSUPPORTED | Outside ITR-1 initial scope | `SALARY_COMPONENT_UNSUPPORTED` | — |
| U-02 | Salary of a person with income from business or profession, or any head the initial ITR-1 slice excludes | UNSUPPORTED | Outside the slice | handled by ITR-1 eligibility blockers | — |
| U-03 | Family pension | UNSUPPORTED here | Income from other sources, not salary | routed to the other-sources schedule | — |

## Rules that follow from this table

1. **No omission.** If any D- or U- item is present, the case yields `BLOCKED` with the list of items and no salary figure,
   even when the other components are fully supported.
2. **No automatic admission.** Employer-reported exemptions for a section not marked RESTRICTED or IN never reduce salary.
3. **Evidence is not truth.** Form 16 values appear as reconciliation lines.
4. **Promotion.** A deferred item moves to IN or RESTRICTED only through a new specification, archived sources, CA approval,
   golden cases and a new release; the supported scope is part of the release and is hash-locked with it.
