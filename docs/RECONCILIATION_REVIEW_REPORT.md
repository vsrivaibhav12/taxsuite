# Reconciliation comparison report for CA approval

Status: **for approval, not approved** (23 November 2026). Describes the behaviour implemented in `packages/application/src/import-reconciliation.ts`. All examples are synthetic. Companion to `docs/RECONCILIATION_SPECIFICATION.md`, which carries the full rule list.

How to use: for each row mark Approve, Change or Reject and sign at the end. Nothing here changes an entered schedule; imported values stay proposals until a reviewer decides.

## 1. Matching criteria

| # | Criterion | Behaviour today | CA decision |
| --- | --- | --- | --- |
| 1 | Amount | Exact to the paisa, no tolerance | |
| 2 | Deductor name | Compared after case, punctuation and spacing are ignored; required for pairing an entered credit | |
| 3 | TAN | Used between imported records (AIS vs Form 26AS); entered credits have no TAN | |
| 4 | Section / nature | Part of the imported-record key; entered credits have no section | |
| 5 | Date | Part of the imported-record key; same amount on another date is a different credit | |
| 6 | Source reference | Kept for audit, not used for matching | |
| 7 | **Amount alone** | **Never** establishes a match | |

## 2. Possible matches (never automatic)

| Situation | Result | What the reviewer sees |
| --- | --- | --- |
| Entered credit has the same amount but a different payer name | `NEEDS_REVIEW` | Candidate entered record named; not paired |
| Entered credit has the same amount and no payer | `NEEDS_REVIEW` | Same as above |
| Imported record has no deductor name | `NEEDS_REVIEW` | Not paired |
| Same name and amount, different date | Different credit | Reported separately |

## 3. Duplicate handling

| Situation | Result |
| --- | --- |
| Identical key twice in one source | `POSSIBLE_DUPLICATE`; credit counted once |
| Same key in AIS and Form 26AS | One credit, two sources |
| Same amount one day apart | Two credits (CA to confirm) |

## 4. Unmatched records

| Situation | Result |
| --- | --- |
| Imported credit with no entered credit | `MISSING_A` (not entered) |
| Entered credit supported by no import | `MISSING_B` (not in imports), only when AIS or Form 26AS was imported |
| Credit in only one of AIS and Form 26AS when both imported | `NEEDS_REVIEW` |

## 5. Financial-year boundaries

The financial year is derived from the case assessment year (AY 2026-27 is 2025-04-01 to 2026-03-31, both ends inclusive). A credit dated outside it is `NEEDS_REVIEW` even when name and amount agree. A date that cannot be read is not flagged.

## 6. TDS credit identity

An imported TDS credit is the cluster `TAN | section | amount | date`. It is paired with an entered credit only on equal amount and equal normalised payer name. Form 16 salary TDS is compared with the section 192 credits, each counted once. No amount-only fallback exists; the earlier one was removed.

## 7. Evidence

`packages/application/src/import-reconciliation.spec.ts` (26 cases), `apps/api/test/imports-reconciliation.integration.test.ts`, `e2e/09-imports.spec.ts`, `e2e/10-import-pipeline.spec.ts`.

## 8. Open questions (unchanged)

Which date identifies a credit; whether an equal source reference merges records; adjacent-date near-duplicates; rupee rounding for Form 16 comparisons; AIS feedback status; out-of-year credits; whether TAN must be captured first.

## Approval

Reviewer: ________  Date: ________  Outcome: Approved / Approved with changes / Rejected
