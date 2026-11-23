# Salary — CA decision and sign-off register (AY 2026-27)

Status: **OPEN. No decision below has been made. Every sign-off field is blank on purpose.**
Nothing in this register may be filled by an engineer or an AI assistant; each entry is the CA reviewer's own decision (R9, R13).
Phase 9B (implementation) must not start until sections 1–4 are complete and approved.

## 1. Decisions required

"Draft recommendation" is the drafter's suggestion, labelled `DRAFTER_UNVERIFIED`; the CA may overrule it.

| ID | Question | Why it matters | Draft recommendation | Needs source | CA decision | Decided by / date | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Q1 | By what permitted route will the missing official sources (B-01 to B-09) be obtained or supplied? May a retrieval be attempted from an internet-connected workstation under `fetch_official_sources.py`? | Without archived bytes nothing can be released (R1, R2, R4). | Owner supplies or retrieves under CA supervision; each file hashed and manifested. | B-01…B-09 | | | OPEN |
| Q2 | What exactly does section 115BAC(2) disallow for AY 2026-27, and what are its exceptions (especially for s.10(14))? | Defines regime availability of every exemption and deduction. | Read the enacted text; keep the list as release data, not code. | B-01 | | | OPEN |
| Q3 | Multiple employers: is one standard deduction applied to the aggregate of the year's salary? How are overlapping (concurrent) employments treated? | Over-deduction when each Form 16 shows its own deduction. | One deduction on the aggregate; overlapping employments supported as separate records with a warning (working design, Phase 9A.3). Rent allocation for a shared residence is a new question (revision log N-1). | B-01 | | | OPEN |
| Q4 | Standard deduction: confirm the amounts (old and new regime) for AY 2026-27, and against which amount the cap is tested: s.17(1) salary only, salary including perquisites and profits in lieu, salary after exemptions, or after other s.16 deductions. | Changes results at the boundary (for example SAL-C03, SAL-C12). | Test against salary after exemptions; amounts ₹50,000 old, ₹75,000 new. | B-01, B-02, B-03 | | | OPEN |
| Q5 | Confirm that `17(2)(iv)` is the clause for an obligation of the employee paid by the employer and `17(2)(vi)` for specified securities; identify the CBDT notification(s) that prescribe the two amounts that became "as may be prescribed" from 1 April 2026, and the rule 3 amendment. | The perquisite scope depends on it; two thresholds are unresolved. | Keep perquisites other than 17(2)(iv) deferred. The two limits are tracked for the following tax year, not an AY 2026-27 blocker (scope D-02); Notification 133/2025 is identified in the register but not archived (revision log N-2). | B-01, B-04, B-05 | | | OPEN |
| Q6 | For rule 2A, how is "salary" defined (basic + DA forming part of retirement benefits + commission on turnover)? For s.16(ii), is "salary exclusive of any allowance, benefit or other perquisite" equal to basic salary? | Bases for the HRA and EA limbs. | Basic + DA forming part + turnover commission; EA base is basic. | B-01, B-05 | | | OPEN |
| Q7 | HRA restriction: is period-based HRA (one residence per employment, occupancy period equal to the employment period, months derived from the dates, tenant not owner) acceptable for the first release, with part-year within a longer employment, sequential and concurrent residences deferred? | Narrow scope. | Accept the period-based restriction (no mandatory 12 months). | B-05 | | | OPEN |
| Q8 | List of cities treated as metro for rule 2A in AY 2026-27 and the percentages (50% / 40% / 10%). | The HRA formula parameters. | Parameter list from the rule text. | B-05 | | | OPEN |
| Q9 | Landlord PAN: threshold and whether absence blocks or only warns. | Evidence requirement for HRA. | Warn (`LANDLORD_PAN_MISSING`); do not block. | B-06 | | | OPEN |
| Q10 | Tax on employment: is there a ceiling to apply (article 276), and is "paid by the assessee during the year" the test even when the employer deducts it? | Whether the engine caps or only records. | Record as paid; add a ceiling only if the CA states one. | B-01 | | | OPEN |
| Q11 | Section 10(14)/rule 2BB: confirm all allowance claims stay deferred and block, including those allowed under the new regime. | Narrow scope. | Defer. | B-01, B-05 | | | OPEN |
| Q12 | Is the existing `REGIME_PREFERENCE` election the taxpayer's final return regime for salary computation? How is an opt-out of the default new regime recorded? | `selectedRegime` carrier; avoids adopting the employer's TDS regime. | Yes, with an explicit "final return" confirmation. | B-01, B-06 | | | OPEN |
| Q13 | Confirm that no statutory rounding applies inside the salary head and that rounding of total income (s.288A) belongs to the later regime/total-income milestone. | Rounding rule and stage. | Confirm. | B-08 | | | OPEN |
| Q14 | Reconciliation with Form 16: exact-paise comparison or a tolerance; which differences warn? | Warning noise versus missed errors. | Exact paise; always report the difference. | — | | | OPEN |
| Q15 | Release structure and reviewers: one salary release (`SALARY-RL-001`) or split by component; who signs as `CA_REVIEWER`; confirm approval scope `RELEASE`. | Maker-checker on the release. | One release; named CA reviewer. | — | | | OPEN |
| Q16 | Confirm the supported scope table: IN / RESTRICTED / DEFERRED / UNSUPPORTED classification of each component, and that only items that could change the salary figure block (taxable but non-deductible allowances, other-head income and downstream relief do not). | Defines the first release boundary. | Approve the revised table (Phase 9A.3 working design). | — | | | OPEN |
| Q17 | HRA across overlapping employments (N-1): is HRA computed once per residence-occupation period at taxpayer level, aggregating HRA received and rule 2A salary across the relevant employments and counting rent once? What when only one concurrent employer pays HRA? May sequential residences be computed as separate calculation periods? | Different methods give different exemptions (SAL-C18, C19, C20). | Option A: aggregate HRA received, aggregate rule 2A salary, rent once; no employer-wise rent split; sequential residences stay deferred (D-09b) until the CA admits separate periods. See `SALARY_DESIGN_DECISIONS_9A4.md` section 1. | B-01, B-05 | | | OPEN |
| Q18 | Notification No. 133/2025 and the section 17(2) limits (N-2): do the pre-amendment thresholds ("fifty thousand rupees", "two lakh rupees") remain the AY 2026-27 treatment, with the notification relevant only from the tax year after FY 2025-26? | Perquisite taxability thresholds; also fixes what B-04 must supply. | Retain the pre-amendment thresholds for AY 2026-27; track the notification for the following tax year; keep it `IDENTIFIED_NOT_ARCHIVED`. | B-04 | | | OPEN |
| Q19 | Entertainment allowance eligibility (N-3): is a PSU employee eligible under the statutory wording of section 16(ii)? The ITR-1 validation rules (57, 58) recognise Central Government, State Government and PSU employees; the Act text is not archived. | Changes SAL-C26 by ₹5,000; the eligibility parameter stays unverified. | No settlement proposed. Working mapping stays Central and State Government only; the CA reads s.16(ii) from B-01 and decides, recording separately whether the validation utility and the Act agree (R4). | B-01 | | | OPEN |
| Q20 | HRA without actual rent (N-4): confirm no exemption, full HRA taxable, warning rather than an automatic block, and a review warning where employer evidence conflicts. | Defines SAL-C21 and SAL-C22. | Confirm as drafted. | B-01, B-05 | | | OPEN |

## 2. Source closure sign-off

Fill when the bytes are archived, hashed and manifested.

| ID | Source | Archived path | SHA-256 | Retrieved (IST) | Provisions checked against archive | CA reviewer | Date | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B-01 | Income-tax Act, 1961 (AY 2026-27 text) | | | | | | | OPEN |
| B-02 | Finance (No. 2) Act, 2024 | | | | | | | OPEN |
| B-03 | Earlier Finance Acts for s.16 | | | | | | | OPEN |
| B-04 | Notification(s) on s.17(2) prescribed amounts; rule 3 | | | | | | | OPEN |
| B-05 | Income-tax Rules, 1962 and amendment chain (rules 2A, 2B, 2BB, 3) | | | | | | | OPEN |
| B-06 | CBDT circulars (HRA, Form 12BA, regime declaration) | | | | | | | OPEN |
| B-07 | Notified limits for s.10(10AA) and related | | | | | | | OPEN |
| B-08 | Section 288A text | | | | | | | OPEN |
| B-09 | Authorised Form 16 samples and prescribed Form 16 format | | | | | | | OPEN |
| FA-2025 | Finance Act, 2025 (held; hash `6eb45d58…42dd6`) — CA to confirm the section 3.1 findings of the source register | `knowledge-base/03_Finance_Acts/Finance_Act_2025.pdf` | `6eb45d58a1859b5a25ab3d4ce9a56726121662d76b2ce3ee3b87b66274d42dd6` | 2026-11-21 | | | | CA REVIEW PENDING |

## 3. Specification approval

| Document | CA reviewer | Date | Decision | Comments |
| --- | --- | --- | --- | --- |
| `SALARY_LEGAL_SOURCE_REGISTER.md` | | | | |
| `SALARY_COMPUTATION_SPECIFICATION.md` | | | | |
| `SALARY_REGIME_COMPARISON.md` | | | | |
| `SALARY_SUPPORTED_SCOPE.md` | | | | |
| `PROPOSED_SALARY_RELEASE_MANIFEST.yml` | | | | |

## 4. Golden case sign-off

For each case the CA records an **independent** recomputation made before looking at the drafted figure.

| Case | CA's independent result | Matches draft? | Parameter or rule corrected | Reviewer | Date | Approval status |
| --- | --- | --- | --- | --- | --- | --- |
| SAL-C01 | | | | | | NOT REVIEWED |
| SAL-C02 | | | | | | NOT REVIEWED |
| SAL-C03 | | | | | | NOT REVIEWED |
| SAL-C04 | | | | | | NOT REVIEWED |
| SAL-C05 | | | | | | NOT REVIEWED |
| SAL-C06 | | | | | | NOT REVIEWED |
| SAL-C07 | | | | | | NOT REVIEWED |
| SAL-C08 | | | | | | NOT REVIEWED |
| SAL-C09 | | | | | | NOT REVIEWED |
| SAL-C10 | | | | | | NOT REVIEWED |
| SAL-C11 | | | | | | NOT REVIEWED |
| SAL-C12 | | | | | | NOT REVIEWED |
| SAL-C13 | | | | | | NOT REVIEWED |
| SAL-C14 | | | | | | NOT REVIEWED |
| SAL-C15 | | | | | | NOT REVIEWED |
| SAL-C16 | | | | | | NOT REVIEWED |

## 5. Release gate

`SALARY-RL-001` may be promoted only when all of the following are recorded here: every source in section 2 closed; every decision in
section 1 decided; section 3 approved; every golden case in section 4 approved; the release approved by a `CA_REVIEWER` with scope `RELEASE`.
Today **none** of these is true, so no statutory salary rule exists and the engine continues to compute only from the synthetic release.
