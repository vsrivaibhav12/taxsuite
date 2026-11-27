# Assumption Register

Where an exact legal source was missing or ambiguous, the build proceeds from the best available reading and the choice is recorded here (R2, as rewritten on 2026-11-27). Each entry names where the assumption lives so the owner can test it.

| ID | Area | Assumption | Where in code | Source consulted | Status |
|---|---|---|---|---|---|
| A-001 | Salary | Standard deduction applied under the framework rules in force for AY 2026-27; no per-employer apportionment. | `packages/tax-engine/src/computation/salary*` | Income-tax Act 1961 s.16(ia); Finance Act 2025 | OPEN |
| A-002 | Salary | Multiple employers produce a blocker rather than a combined computation. | tax-engine blockers | Engineering decision | OPEN |
| A-003 | Salary | Record-only exemptions (e.g. HRA) are not computed. | salary schedule | Rule 2A / s.10(13A) not implemented | OPEN |
| A-004 | Surcharge | Marginal relief at the surcharge thresholds follows the slab-wise formulation implemented in `surcharge`. | tax-engine surcharge | Finance Act 2025 First Schedule | OPEN (previously CA question 1) |
| A-005 | Interest | Statutory interest 234A/B/C follows the engineering reading; rounding per s.234 month rules. | tax-engine interest | Income-tax Act 1961 ss.234A–234C | OPEN (was LEGAL-005) |
| A-006 | Imports | AIS/26AS/prefill mapping follows TaxSuite's own versioned contracts, not an official layout. | `packages/*` import adapters | No official layout available | OPEN |
| A-007 | ITR-1 | Field mapping follows the candidate schema release pinned in `packages/itr-adapters`; identity, bank and verification data not yet mapped. | `packages/itr-adapters/src/itr1-ay2026-27.ts` | Official ITR-1 schema (pinned SHA-256) | OPEN |
| A-008 | ITR-4 | 44AD/44ADA/44AE presumptive rates and limits per Act as amended; no rule released yet. | not built | `docs/statutory/AY2026-27/ITR4_PRESUMPTIVE_SCOPE.md` | OPEN |
| A-009 | Reconciliation | Matching uses deductor name + exact paisa amount, no tolerance. | reconciliation service | Engineering decision | OPEN (previously CA question 4) |
| A-010 | Interest base | Fixed-deposit interest is not part of any deduction base. | deductions | Engineering reading | OPEN (previously CA question 2) |
| A-011 | Slabs | Old-regime slabs are for an individual below 60; senior (3,00,000) and super-senior (5,00,000) basic exemption limits are not modelled. | `ay2026-27-release.ts` `TAX.SLABS.OLD` | Finance Act 2025 First Schedule Part III | OPEN |
| A-012 | Surcharge | Old regime up to 37%; the 15% cap on dividend and capital-gain income is not modelled. | `SURCHARGE.BANDS.OLD/NEW` | Finance Act 2025 First Schedule | OPEN |
| A-013 | Surcharge | New regime surcharge capped at 25%. | `SURCHARGE.BANDS.NEW` | s.115BAC; Finance Act 2023 onwards | OPEN |
| A-014 | 80D | Single Rs 25,000 cap; senior-citizen (Rs 50,000) and parents' limits and preventive health check-up sub-limit are not modelled. | `DEDUCTION.80D.CAP` | s.80D | OPEN |
| A-015 | 80CCD(2) | Cap is the Rs 7,50,000 aggregate employer-contribution ceiling; the 14% (new) / 10% (old) of salary limit is not modelled. | `DEDUCTION.80CCD2.CAP` | s.80CCD(2); s.17(2)(vii) | OPEN |
| A-016 | Sources | Cited sources for release ACT1961.AY2026-27.R1 are not archived and hashed in the source register, so the yml release pipeline cannot carry it; it lives as an in-code bundle seeded by migration 018. | `packages/tax-engine/src/ay2026-27-release.ts`, `database/018_ay2026_27_rule_release.sql` | none archived | OPEN |
| A-017 | Interest | 234A from the day after the due date; 234B from 1 April with the 90% and Rs 10,000 tests and the senior-citizen exemption fact `ADVANCE_TAX_EXEMPT_SENIOR`; 234C at 3/3/3/1 months with the 12%/36% provisos. Not modelled: exclusion of capital-gain, dividend and lottery shortfalls from 234C, self-assessment tax paid before filing reducing the 234B base, rounding under s.288B. | `ay2026-27-release.ts`, `interest.ts`, `interest-ay2026-27.spec.ts` | ss.234A-234C; incometaxindia.gov.in 234B/234C explainers | OPEN (engine extended 2026-11-27; hand-worked tests pass) |
| A-018 | Rounding | Total income rounded to the nearest Rs 10 (s.288A) and total tax/refund to the nearest Rs 10 (s.288B), paise ignored first; remaining paise-bearing form fields are rounded half-up to whole rupees in the ITR-1 adapter. | `ROUNDING.POLICIES` in `ay2026-27-release.ts`; `wholeRupeeRounding` in `itr1-ay2026-27.ts` | ss.288A, 288B | OPEN |
| A-019 | ITR-1 | Section 89 relief is written as 0 because arrears relief is not modelled; net salary is income from salary plus section 16 deductions (section 10 exemptions are record-only). | `itr1-ay2026-27.ts` | Form ITR-1 AY 2026-27 | OPEN |

New assumptions are appended with the next ID. When the owner confirms or changes one, set its status to `CONFIRMED` or `CHANGED` and link the ticket.
