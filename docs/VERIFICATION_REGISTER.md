# Verification Register

Owner-run. Replaces CA sign-off (see `docs/DIRECTION_2026-11-27_BUILD_THEN_OWNER_VERIFY.md`).

Every module starts `UNVERIFIED`. After you test it, change its status and fill in the date and notes. Exports carry an UNVERIFIED marker until the modules they depend on are `VERIFIED`.

Statuses: `UNVERIFIED` (built, not tested by the owner) · `IN_TEST` · `VERIFIED` · `DEFECT` (found a problem; link the ticket).

| Module | Depends on | Status | Verified on | Notes |
|---|---|---|---|---|
| AY 2026-27 rule release `ACT1961.AY2026-27.R1` (slabs, rebate, surcharge, cess, deductions, interest) | A-004, A-005, A-010..A-017 | UNVERIFIED | | Hand-worked engine checks in `ay2026-27-release.spec.ts`; interest approximates (A-017) |
| Salary schedule and computation (AY 2026-27) | Assumption register A-001..A-003 | UNVERIFIED | | |
| Other sources (interest, dividends) | | UNVERIFIED | | |
| Deductions catalogue (Chapter VI-A) | | UNVERIFIED | | |
| Slabs, rebate 87A, surcharge, cess | A-004 | UNVERIFIED | | |
| Taxes paid / credits (TDS, advance tax, self-assessment) | | UNVERIFIED | | |
| Statutory interest 234A/B/C | A-005 | UNVERIFIED | | |
| Imports (prefill, AIS, 26AS) | A-006 | UNVERIFIED | | |
| Reconciliation (`IMPORTS_VS_ENTERED`) | | UNVERIFIED | | |
| ITR-1 adapter and schema validation | A-007 | UNVERIFIED | | |
| ITR-1 JSON export | ITR-1 adapter | UNVERIFIED | | Journey covered by `e2e/23-statutory-journey.spec.ts`; needs a real software ID (A-022) and a portal upload test |
| Return package freeze and payload-hash approval | | UNVERIFIED | | |
| ITR-4 presumptive income (44AD/44ADA/44AE) | A-028, A-029 | UNVERIFIED | | Engine, release parameters, canvas data entry (business schedule) |
| ITR-4 adapter, portal rules and JSON export | A-031 to A-035 | UNVERIFIED | | Built 2026-11-27; journey in `e2e/24-itr4-journey.spec.ts`; needs a real software ID (A-022) and a portal upload test |
| House property (engine, canvas data entry, ITR-1 and ITR-4 mapping) | A-025, A-027, A-036 | UNVERIFIED | | Built 2026-11-27 |
| Loss set-off (house property only) | A-026, A-037 | UNVERIFIED | | Other loss heads still block the run; per-year allocation of brought-forward loss added for ITR-2 |
| ITR-2 adapter and JSON export | A-038 to A-040 | UNVERIFIED | | Built 2026-11-27; journey in `e2e/26-itr2-journey.spec.ts`; portal rules not coded; needs a portal upload test |
| Books import (Tally trial balance, tie-outs, ledger classification) | A-041, A-042, A-056 | UNVERIFIED | | Built 2026-11-28; file import plus live connector client (TallyConnector 2.0.1, checked against its mock Tally only); nothing computes from books |
| Capital gains (engine, ss.54 family exemptions, s.115BBH, s.74 losses, ITR-2 schedules) | A-060..A-088 | UNVERIFIED | | Built 2026-11-28/29; open items in `docs/ITR2_CAPITAL_GAINS_OPEN_QUESTIONS.md` |
| Business income on regular books (book profit, disallowances, s.32 depreciation) | A-090, A-091 | UNVERIFIED | | Built 2026-11-29 (engine only; no data entry screen, no ITR-3 adapter yet) |
| Business loss settlement (ss.32(2), 71, 72, 73) | A-092 | UNVERIFIED | | Built 2026-11-29; set-off against capital gains and a simultaneous house-property loss block the run |
| ITR-3 statements: statement lines, builder, snapshot binding, one source of profit | A-093 to A-097 | UNVERIFIED | | Built 2026-11-29 (engine and snapshot; no data entry for stock facts or mapping of the new lines beyond the existing picker, no ITR-3 adapter yet) |
| ITR-3 adapter (regular books, business income only): statements, OI, BP, depreciation, TI, TTI, portal rules | A-098 to A-101 | UNVERIFIED | | Built 2026-11-29; not yet routed, exported or shown in the web app; loss set-off, other heads and Schedule VIA not built; needs a portal upload test |
| ITR-3 loss schedules inside the business head (CYLA, BFLA, CFL, UD) and carry-forward timing | A-108, A-109 | UNVERIFIED | | Built 2026-11-30; set-off against other heads, speculative and s.35 losses not built; the year-row placement in Schedule UD and the loss-versus-depreciation split in CYLA need a portal upload test |
| ITR-3 salary, house property and other sources schedules; set-off between heads | A-110, A-111 | UNVERIFIED | | Built 2026-11-30; the order of set-off between heads is the adapter's presentation of one engine figure; a house property loss reaching business income and depreciation against another head are gaps |
| ITR-3 taxes-paid schedules (TDS1, TDS2, TCS, IT) and Schedule VIA | A-112, A-113 | UNVERIFIED | | Built 2026-11-30; credit details conventions (TAN, section, head of income) are ours; the sub-schedules behind Chapter VI-A claims are not built |
| ITR-3 capital gains and manufacturing account | A-114, A-115 | UNVERIFIED | | Built 2026-11-30; capital gains reuse the ITR-2 mapper; the manufacturing account needs the PL_MFG_* mapping and optional opening and closing raw material and work in progress; closing stores still blocks; migration 027 not yet run against the embedded database |
| Browser extension: capture, attach approved JSON, record acknowledgement | `docs/DIRECTION_2026-11-30_BROWSER_EXTENSION.md` | UNVERIFIED | | Built 2026-11-30. Tested on a synthetic page with a stub Chrome API, and unit-tested (classification, API client, hash check, no-portal-actions guard). **Not run in Chrome as an installed extension and not run on the live portal**: the blob-download hook, the upload-field fill and the acknowledgement wording are assumptions. Side panel and cookie/CSRF behaviour from an extension origin need a real check. AY cases under Act 1961 only. |
| Canvas read model `GET /tax-cases/{id}/canvas` | | UNVERIFIED | | Built 2026-11-30; integration test compares every section with its own endpoint. Server-side database work is not deduplicated yet. |
| Canvas workspace and design system | | UNVERIFIED | | |

| Official portal acquisition (prefill, AIS, 26AS) | A-103 to A-107 | UNVERIFIED | | Built 2026-11-29; synthetic artifact tests and PostgreSQL/API acquisition, lineage, duplicate and source-set reconciliation coverage; authenticated portal selectors and real layouts still need owner verification |
| Surcharge cap on tax attributable to dividends (15%) | A-257 | UNVERIFIED | | Built 2026-11-30 from the department surcharge FAQ; tax on dividends taken as marginal slab tax; hand-worked cases in `phase1-rebate-characterization.spec.ts` |
| s.234C provisos for late capital gains and dated dividends | A-258 | UNVERIFIED | | Built 2026-11-30 from the text of s.234C; exclusion applies only when the tax on the late income is paid later; hand-worked cases in `phase1-guardrails.spec.ts`; lottery winnings not modelled; undated dividend with later payments blocks |
| s.234F fee for a late return | A-020 | UNVERIFIED | | Built 2026-11-30; released instruction S234F, in the interest total, mapped by the ITR-1/2/3/4 adapters; tests in `late-fee.spec.ts` |
| Interest base rounded down to Rs 100 (rule 119A(c)) | A-018 | UNVERIFIED | | Added 2026-11-30 as an INTEREST_BASE policy in the AY 2026-27 release (lock re-recorded, release still owner-unverified) |
| s.87A boundary tests and characterization snapshots | A-074, A-075 | UNVERIFIED | | Built 2026-11-30; expected amounts are hand-worked, not owner-verified; snapshots in `computation/__snapshots__/` are the differential baseline |
| Stage-graph kernel (normal-rate tax chain) | | UNVERIFIED | | Built 2026-11-30; not used by `computeTaxCase`; differential test against the engine in `kernel/tax-chain.spec.ts` |
| Amount expressions (`=42000*12+15000`) in sheet cells | | UNVERIFIED | | Built 2026-11-30; exact rationals, no eval; the raw expression is not yet stored as a working note |
| Changes since last review (rail card) | | UNVERIFIED | | Built 2026-11-30; baseline is the newest earlier run with an APPROVED calculation decision; run output only |
| Exception triage on the dashboard | | UNVERIFIED | | Built 2026-11-30; groups by status and due date only |
| Challan ITNS 280 payment kit | A-259 | UNVERIFIED | | Built 2026-11-30; refuses stale, preview, late-filed (s.234F not computed) and unresolved-interest runs |
| ITD JSON round-trip checker | | UNVERIFIED | | Built 2026-11-30; library only, not yet run against a real adapter export |
| Bulk preparation runner | | UNVERIFIED | | Built 2026-11-30; library only, no endpoint or queue |
| Bulk readiness endpoint `POST /tax-cases/bulk-readiness` and dashboard panel | | UNVERIFIED | | Built 2026-11-30; read-only, per-case isolation, firm isolation tested in `bulk-readiness.integration.test.ts`; runs inline, not through the Redis queue (unavailable here) |
| Next-in-review-queue link in the case switcher | | UNVERIFIED | | Built 2026-11-30; skips cases the user prepared; no browser test yet |
| Item 9 indexed versus unindexed property tests | A-065, A-081 | UNVERIFIED | | Added 2026-11-30 (`phase1-indexation.spec.ts`); relief never goes below zero special-rate tax and creates no loss |
| Item 7 business plus house-property loss guardrail test | A-092 | UNVERIFIED | | Added 2026-11-30 in `business-losses.spec.ts` |
| Item 2 rounding boundaries and item 6 surcharge monotonicity sweep | | UNVERIFIED | | Added 2026-11-30; all four stages now have a released policy, tested at every boundary |
| Expression working note, cell undo/redo | | UNVERIFIED | | Built 2026-11-30; the raw expression is saved in the record's `details.amountExpression` (the server replaces details whole, so the cell sends it back whole); undo and redo are ordinary version-checked saves, session-local |
| Sticky tax delta bar | | UNVERIFIED | | Built 2026-11-30; stored-run figures only, no browser-side computation; the other regime is a difference, never a saving |
| Copy-only client request list | | UNVERIFIED | | Built 2026-11-30; prior-year comparison only, not yet cross-checked with AIS or 26AS |
| Lottery and gaming winnings guardrail | A-260 | UNVERIFIED | | Built 2026-11-30; blocks the run instead of taxing winnings at slab rates; s.115BB itself not modelled |
| Challan kit: s.234F fee line, minor head 300 note | A-261 | UNVERIFIED | | Updated 2026-11-30 from the department's e-Pay Tax help |
| Sheet density (row padding, card gap) and focus/scroll kept after a save | A-262 | UNVERIFIED | | Measured 2026-11-30 at 1366 x 768 before the change (2,512 px sheet, 45 px rows); `16-canvas.spec.ts` proves a save keeps the focused cell and the scroll position |
