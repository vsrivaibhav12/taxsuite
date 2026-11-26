# Salary — where CA / owner input is required (AY 2026-27)

One page that answers: **what do I need from the CA, in what order, and what does each answer unblock?**
It adds no law and no decision. The full wording of every question, the archived evidence and the draft
recommendation are in `CA_REVIEW_PACK.md` and `SALARY_CA_DECISION_REGISTER.md`; this file only orders them.

## How an input is recorded (so nothing is inferred)

- Each decision is recorded **individually** in `SALARY_CA_DECISION_REGISTER.md` with: your name or ID, the date, the
  supporting source and your rationale. A general "go ahead" or "accept all" is not recorded as 20 decisions.
- To answer, reply per ID in any form, for example `Q9: accept the draft` or `Q8: metro list = <list>, source = <file>`.
  I transcribe what you state, quote it, and leave anything you did not state blank.
- Neither an engineer nor an AI assistant fills a decision. If a decision needs a source, the bytes must be archived first.

## Step 0 — Owner actions that unblock everything (sources)

| ID | What is needed | Who | Unblocks |
| --- | --- | --- | --- |
| **Q1** | Choose the permitted route to obtain B-01…B-09: allow a retrieval from an internet-connected workstation with `knowledge-base/tools/fetch_official_sources.py`, or supply the official files yourself | CA decides, owner retrieves | Every statement can only move from `DRAFTER_UNVERIFIED` to `VERIFIED_ARCHIVED` once bytes exist |
| B-01 | Income-tax Act, 1961 consolidated text for AY 2026-27 (note which edition and date it reflects) | Owner | s.10, 15, 16, 17, 115BAC text |
| B-02 | Finance (No. 2) Act, 2024 (s.16(ia) and s.115BAC(1A)) | Owner | New-regime standard deduction |
| B-04 | CBDT notification(s) behind the s.17(2) "as may be prescribed" limits (Notification 133/2025 is identified, bytes are not archived) | Owner | Perquisite limits (Q5, Q18) |
| B-05 | Income-tax Rules, 1962 with amendments to 31 March 2026: rules 2A, 2B, 2BB, 3 | Owner | HRA, perquisites |
| B-06 | CBDT circulars on HRA landlord PAN, Form 12BA, regime declaration (Form 12BAA) | Owner | Q9, Q12 |
| B-03, B-07, B-08, B-09 | Earlier Finance Acts (old-regime standard deduction), leave-encashment limit, s.288A rounding text, authorised genuine Form 16 samples | Owner | Deferred items and rounding; B-09 is gated by OPS-001 before any parser claims an official layout |

## Step 1 — Decisions, in dependency order

"Blocks" is what stays impossible in the build until the decision exists.

| Group | ID | Decision needed from the CA | Blocks |
| --- | --- | --- | --- |
| A Framework | **Q2** | Exactly what s.115BAC(2) disallows and its exceptions (especially within s.10(14)) | Which exemptions and deductions exist per regime |
| A | **Q12** | Is the `REGIME_PREFERENCE` election the final-return regime for salary, and how is an opt-out of the default new regime recorded | Regime carrier in the engine |
| D Section 16 | **Q4** | Standard-deduction amounts (old and new regime) and the base the cap is tested against | Standard deduction parameters |
| D | **Q10** | Tax on employment: is any art. 276 ceiling applied, and is "paid by the assessee in the year" the test | Professional-tax deduction |
| E Employers | **Q3** | One standard deduction on the aggregate of all employers? How are overlapping employments treated | Multiple-employer computation |
| B Perquisites | **Q5** | Confirm clauses 17(2)(iv) and 17(2)(vi); identify the notification behind the prescribed limits | Perquisite handling |
| C Exemptions | **Q6** | Meaning of "salary" for rule 2A and for s.16(ii) | HRA base, entertainment allowance |
| C | **Q7** | Is period-based HRA (one residence per employment, occupancy equal to the employment period, tenant not owner) acceptable for the first release | HRA scope |
| C | **Q8** | Metro city list and the 50% / 40% / 10% parameters from the rule text | HRA parameters |
| C | **Q9** | Landlord PAN: threshold, and warn or block when absent (draft: warn) | HRA evidence rule |
| C | **Q11** | Confirm all s.10(14) / rule 2BB allowance claims stay deferred and block (draft: defer) | Allowance handling |
| F Reconciliation | **Q13** | Confirm no rounding inside salary; s.288A rounding belongs to total income | Rounding stage |
| F | **Q14** | Form 16 reconciliation: exact paise or a tolerance (draft: exact paise, always report the difference) | Reconciliation warnings |
| G Governance | **Q15** | One salary release or split; who signs as `CA_REVIEWER`; confirm approval scope `RELEASE` | Release and maker-checker |
| G | **Q16** | Confirm the supported-scope table (IN / RESTRICTED / DEFERRED / UNSUPPORTED) in `SALARY_SUPPORTED_SCOPE.md` | What the build implements and what it must refuse |
| H Design | **Q17** | HRA across overlapping employments: once per residence-occupation period at taxpayer level | Multi-employer HRA |
| H | **Q18** | Do the pre-amendment s.17(2) thresholds remain the AY 2026-27 treatment (Notification 133/2025) | Perquisite limits |
| H | **Q19** | PSU eligibility for the entertainment allowance | Entertainment allowance |
| H | **Q20** | HRA when no actual rent is paid | HRA edge case |

## Step 2 — Verification

| What | Who | Notes |
| --- | --- | --- |
| Independently recalculate the 13 computed candidate fixtures (C01…C28 set, `candidate-2`) | CA | Differences are fixed in the case or the specification, never by editing your figure |
| Approve P1…P6 and re-confirm the fixtures | CA | Fixtures then move through `DRAFT → ANONYMISED → CA_VERIFIED → APPROVED` into `packages/qa-fixtures/cases` |
| Specification and golden-case sign-off, and the `RELEASE` approval | `CA_REVIEWER` | Section 5 of the decision register; maker and checker must differ (R13) |

## What I can build while this is open (no unapproved law)

These record facts and show consequences; none computes tax. They stay in the old and new workflows without changing the
frozen baseline.

1. **Per-employer salary components capture** (basic, DA, bonus, commission, fully taxable allowances, arrears, ordinary pension), with the employer category (`employerCategory`) and the period, stored as recorded facts.
2. **HRA facts capture** (rent paid, city, residence period, landlord PAN presence) as recorded facts, labelled "recorded, not computed".
3. **Form 16 evidence to component mapping** so a preparer confirms each proposal (R12).
4. **Salary scope panel**: every item in `SALARY_SUPPORTED_SCOPE.md` with its class and what it does to a run (BLOCKS / WARNS / ROUTED), driven from the scope data, labelled "CA review pending".

## What cannot start until Step 0 and Step 1 are done

The salary computation itself: HRA exemption, standard deduction amounts, multiple-employer aggregation and any release. The repository rule (R2) and the owner's baseline freeze both require the sources and decisions first.
