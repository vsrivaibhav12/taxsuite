# AY 2026-27 ITR schema catalogue — snapshot 15 Nov 2026

**Framework:** Income-tax Act, 1961 / applicable Income-tax Rules, 1962.  
**Period:** income FY 2025-26, return AY 2026-27.  
**Live source:** https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns

| ITR | Schema file | Release snapshot | Validation file | Schema change file |
|---|---|---:|---|---|
| ITR-1 | `ITR-1_2026_Main_V1.1.json` | 30 Jun 2026 (URL path `2026-06`) | V1.0, 15 May 2026 | V1.1, 30 Jun 2026 (not yet collected) |
| ITR-2 | `ITR-2_2026_Main_V1.2.json` | 13 Aug 2026 | indexed | V1.2 indexed |
| ITR-3 | `ITR-3_2026_Main_V1.1.json` | 30 Jun 2026 | indexed | V1.1 indexed |
| ITR-4 | `ITR-4_2026_Main_V1.1.json` | 30 Jun 2026 | indexed | V1.1 indexed |
| ITR-5 | `ITR-5_2026_Main_V1.1.json` | 5 Aug 2026 | indexed | verify portal changelog |
| ITR-6 | `ITR-6_2026_Main_V1.0.json` | 4 Aug 2026 | indexed | verify portal changelog |
| ITR-7 | `ITR-7_2026_Main_V0.1.json` | 9 Jul 2026 | indexed | verify portal changelog |

The exact download URLs and local destinations are in `10_Source_Register/source_manifest.json`.

## Utility snapshot

The portal snapshot on 15 Nov 2026 showed:
- Common Offline Utility for ITR-1/2/3/4: v1.2.5, latest release 16 Oct 2026.
- ITR-2 Excel utility: v1.5, latest release 12 Nov 2026.
- ITR-3 Excel utility: v1.4, latest release 15 Oct 2026.
- ITR-4 Excel utility: v1.2, latest release 1 Sep 2026.
- ITR-5 standalone utility: v1.0.4 latest 30 Oct 2026; Excel v1.6 latest 29 Oct 2026.
- ITR-6 standalone utility: v1.0.2 latest 4 Nov 2026; Excel v1.2 latest 30 Oct 2026.
- ITR-7 standalone utility: v1.0.1 latest 16 Oct 2026; Excel v1.3 latest 15 Oct 2026.

These are **snapshot details only**. Before a filing release, recheck the live portal and download the latest schema, validation and utility. Never treat an offline utility version as the schema version.

## JSON schema implementation rules

- Store original schema bytes, source URL, retrieval date and SHA-256.
- Parse with AJV in strict mode; preserve official schema exactly.
- Maintain internal domain types independently from the ITR schema.
- Write a versioned adapter per form + schema release.
- Maintain explicit mapping table: internal field → ITR JSON path → unit/scale → transformation → rounding → source fact/evidence.
- Add conditional presence rules and cross-field validations from official validation PDF.
- Keep a portal validation fixture suite for every official validation release.
- Do not hardcode schema version `latest` or download schema dynamically in production.
