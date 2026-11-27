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

New assumptions are appended with the next ID. When the owner confirms or changes one, set its status to `CONFIRMED` or `CHANGED` and link the ticket.
