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
| ITR-4 presumptive income (44AD/44ADA/44AE), engine only | A-028, A-029 | UNVERIFIED | | Engine and release parameters built; the ITR-4 JSON adapter is not built yet |
| House property (engine and ITR-1 mapping) | A-025, A-027 | UNVERIFIED | | Built 2026-11-27; no data-entry screen yet, items go in through the income-items API |
| Loss set-off (house property only) | A-026 | UNVERIFIED | | Other loss heads still block the run |
| Capital gains | | UNVERIFIED | | Not built yet |
| Canvas workspace and design system | | UNVERIFIED | | |
