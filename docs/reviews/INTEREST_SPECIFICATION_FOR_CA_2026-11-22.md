# Interest on tax — specification draft for CA review

**Date:** 22 November 2026. **Status:** DRAFT FOR CA REVIEW. No part of this document is
implemented as statutory logic. **Framework:** prepared for Tax Year 2026-27 (income FY 2026-27)
under the Income-tax Act, 2025, with AY 2026-27 under the Income-tax Act, 1961 as regression data.
The 2025 Act mapping is **not established**; every unmapped item is marked
`LEGAL_SOURCE_REQUIRED` (R2).

## 1. How to review this

The reviewer is asked to complete each "CA decision" column and sign the result. Anything left
blank blocks a statutory interest release (R7, R9). The engine can already provide each input in
the "Engine data" column from confirmed facts and dated credits; no new data capture is implied
except where marked.

Two labels are used:

- **Proposed reading** — the engineering team's reading of the review comments, offered for
  confirmation, not asserted as law.
- **LEGAL_SOURCE_REQUIRED** — the exact provision, rate, threshold or mapping must be supplied
  from an archived official source before any code is written.

## 2. Framework questions (answer first)

| # | Question | Current position | CA decision |
| --- | --- | --- | --- |
| F1 | For Tax Year 2026-27, which section of the Income-tax Act, 2025 corresponds to 1961 Act s.234A, s.234B and s.234C? | `LEGAL_SOURCE_REQUIRED` — no mapping established | |
| F2 | Are the 2026 Rules' interest provisions (rates, rounding, month counting) identical in effect to the 1962 Rules? | `LEGAL_SOURCE_REQUIRED` — Rules 2026 not archived | |
| F3 | Which interest rate per month applies to each provision for each period? | 1% per month is the working assumption; **not verified from archived text** | |
| F4 | What is the round-off rule and stage for interest (annual, per base, final)? | `LEGAL_SOURCE_REQUIRED` — Rule 119A (1962) and the 2025/2026 equivalent not archived | |
| F5 | For AY 2026-27 regression, is the applicable text the 1961 Act as amended by Finance Act 2025 (not Finance Act 2026)? | Proposed: Finance Act 2025 governs AY 2026-27; Finance Act 2026 is a TY 2026-27 source. Confirm. | |
| F6 | What is the due date for each assessee class and case purpose (original, belated, revised), including extensions? | Engine reads a single `ITR_DUE_DATE` fact; extended/class-specific due dates need confirmation | |

## 3. Data the engine can supply

| Input | Source today | Notes |
| --- | --- | --- |
| Tax on total income / tax before interest | computed output | per applied regime |
| TDS / TCS | dated credits | treated as prepaid |
| Advance tax challans (amount, date) | dated credits of type `ADVANCE_TAX` | per-challan rows exist; allocation needs confirmation |
| Self-assessment tax (amount, date) | dated credits of type `SELF_ASSESSMENT_TAX` | |
| `ITR_DUE_DATE`, `ITR_FILING_DATE` | confirmed facts | one due date only |
| Return purpose (original/belated/revised) | case record | not yet an interest input |
| Assessee class and exemptions | facts | exemption facts not modelled |

## 4. Provision sheets

### 4.1 Section 234A (1961) — interest for late filing

| Field | Proposed reading (for confirmation) | Current engine capability | CA decision |
| --- | --- | --- | --- |
| Trigger | Return not filed by the due date | `LATE_FILING` exists | |
| Base | Tax on total income **less** TDS/TCS, advance tax and self-assessment tax already paid | Base is a single methodology; TDS subtraction is not expressed | |
| Rate | 1% per month or part | rate is release data | |
| Period start | Due date | reads `ITR_DUE_DATE` | |
| Period end | Filing date (for a filed return) | reads `ITR_FILING_DATE` | |
| Month counting | Part month as full month | `PART_MONTH_AS_FULL` exists | |
| Special cases | No return filed / assessment; refund cases | not modelled | |
| 2025 equivalent | `LEGAL_SOURCE_REQUIRED` (F1) | none | |

### 4.2 Section 234B (1961) — interest for shortfall in advance tax

| Field | Proposed reading (for confirmation) | Current engine capability | CA decision |
| --- | --- | --- | --- |
| Trigger | Advance tax paid is less than **90%** of assessed tax | only an absolute `minimumBase`; the 90% test cannot be expressed | |
| Base | Assessed tax less advance tax and self-assessment tax paid; TDS/TCS and specified reliefs excluded first | base mixing TDS is not expressed | |
| Rate | 1% per month or part | release data | |
| Period start | 1 April following the FY (i.e. the due date) | reads `ITR_DUE_DATE` | |
| Period end | Filing date / assessment, as applicable | filing date only | |
| Payment effect | A self-assessment payment after the due date reduces the base for the remaining period | not modelled | |
| 2025 equivalent | `LEGAL_SOURCE_REQUIRED` (F1) | none | |

### 4.3 Section 234C (1961) — interest for instalment shortfalls

| Field | Proposed reading (for confirmation) | Current engine capability | CA decision |
| --- | --- | --- | --- |
| Base | Tax on returned income **less** TDS/TCS and specified reliefs | `GROSS_TAX` base is used; TDS subtraction absent | |
| Instalments and dates | 15 Jun, 15 Sep, 15 Dec, 15 Mar with **15%, 45%, 75%, 100%** cumulative | dates and percentages are release data | |
| Period per instalment | Fixed: three months for each of the first three, one month for the last | engine charges from each due date to the **filing date** (the defect) | |
| Safe harbours | First instalment: no interest if at least **12%** paid; second: at least **36%** | not expressible | |
| Exemptions/reliefs | Cases relieved from paying instalments (for example certain first-time, senior-citizen, capital-gains or presumptive cases) | not expressible; exact conditions required | |
| 2025 equivalent | `LEGAL_SOURCE_REQUIRED` (F1) | none | |

## 5. Illustrative arithmetic for the CA to verify

These examples use synthetic amounts and the **proposed reading** above. They are arithmetic
illustrations for the reviewer, not a legal conclusion, not golden cases, and not implementation
values. Rate assumed at 1% per month; confirm F3 first.

### 5.1 Month counting (234A-type)

Base 100,000. Due 31 Jul 2026. Filed 12 Sep 2026 (1 month 12 days late).

- Part-month-as-full: 2 months → 2,000.
- Whole-calendar-months only: 1 month → 1,000.
- Filed 12 Aug 2026 (12 days late): 1 month → 1,000 under part-month-as-full; 0 under whole months.

**Question:** which convention applies, and does the part month at each end count separately?

### 5.2 90% threshold (234B-type)

Assessed tax 250,000; advance plus self-assessment paid 200,000 (80%).

- Trigger met; shortfall 50,000; due date to filing 2 months → 1,000.
- Variant: paid 230,000 (92%). Proposed reading: no 234B interest because advance tax is at least
  90% of assessed tax.

**Question:** confirm the 90% test, the base exclusions and the treatment of the 8% unpaid.

### 5.3 Instalment base and fixed period (234C-type)

Tax on returned income 400,000; TDS 0. Payments: 40,000 by 15 Jun; 160,000 by 15 Sep; 280,000 by
15 Dec; 360,000 by 15 Mar.

| Instalment | Required | Paid | Shortfall | Proposed months | Interest |
| --- | --- | --- | --- | --- | --- |
| 15 Jun (15%) | 60,000 | 40,000 | 20,000 | 3 | 600 |
| 15 Sep (45%) | 180,000 | 160,000 | 20,000 | 3 | 600 |
| 15 Dec (75%) | 300,000 | 280,000 | 20,000 | 3 | 600 |
| 15 Mar (100%) | 400,000 | 360,000 | 40,000 | 1 | 400 |
| **Total** | | | | | **2,200** |

- Safe harbour variant: first instalment paid 48,000 (12%). Proposed: no interest for the June
  instalment; otherwise 12,000 × 3 × 1% = 360.
- Same facts under the current engine's until-filing period for a 31 Jul 2026 filing: 14, 11, 8 and
  5 months → 2,800 + 2,200 + 1,600 + 2,000 = **8,600**. The difference is the defect under review.
- TDS-covered variant: tax 200,000, TDS 200,000, no advance tax. Proposed base: zero → no 234C
  interest. Current generic base would charge on 200,000 (15%/45%/75%/100%) for the counted
  months. Confirm that TDS is excluded from the instalment base.

**Question:** confirm the fixed periods, the 12%/36% safe harbours, and whether shortfalls are
measured cumulatively or per instalment.

## 6. Acceptance criteria for a statutory interest release

1. The CA has signed this document with every decision column completed and sources cited.
2. The controlling provisions for both frameworks are archived as bytes with SHA-256 and retrieval
   metadata; the 1961→2025 mapping is recorded (R10).
3. Provision-specific modules replace the generic instruction shape for statutory use, each with
   unit tests derived from this specification (R1, R5, R7).
4. Golden cases cover: no interest, late filing, 234B below and above 90%, each 234C instalment,
   each safe harbour, a TDS-only case and a part self-assessment payment, with CA-approved
   expected results (R9).
5. `pnpm validate:rules` passes for the release, and the release approval scope names the interest
   provisions.
6. Until all five hold: statutory interest stays unavailable; missing or unverified interest is
   never shown as zero (`INTEREST_UNVERIFIED`).

## 7. Research tickets to raise (LEGAL_SOURCE_REQUIRED)

| ID | Ticket | Owner |
| --- | --- | --- |
| LEGAL-INT-001 | Archive 1961 Act ss.234A/234B/234C text applicable to AY 2026-27 | CA |
| LEGAL-INT-002 | Map 2025 Act equivalents for TY 2026-27 (F1) | CA |
| LEGAL-INT-003 | Confirm rates, month counting and part-month convention per provision | CA |
| LEGAL-INT-004 | Confirm bases, 90% test, 12%/36% safe harbours and exemption conditions | CA |
| LEGAL-INT-005 | Confirm interest rounding rule and stage (Rule 119A and successor) | CA |
| LEGAL-INT-006 | Confirm due-date extensions and class-specific due dates for the target period | CA |
