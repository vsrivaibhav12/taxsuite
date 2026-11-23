# Revised Stage 0 exit checklist

Status: **Revised 2026-11-23 for dual-track legal reconciliation.**
Purpose: separate the engineering Stage 0 baseline from production-data readiness and statutory release readiness.

## A. Engineering baseline — required before Stage 0 exit

| # | Gate | Required evidence | Status |
| --- | --- | --- | --- |
| A1 | Repository baseline identified | Exact commit, clean-tree record and runtime recorded. | Complete: `1635363`, Node 26.13.0 / pnpm 12.21.0, `docs/STAGE0A_BASELINE_VERIFICATION_2026-11-23.md`. |
| A2 | Full verification passed | `pnpm verify` passed against A1. | Complete at A1: 807 unit/integration tests passed with 1 skipped; 95 browser tests passed with 1 headed-only skip. |
| A3 | Runtime checks not relaxed | No timeout increase or runtime-floor bypass. | Complete for A1; hosted CI remains unverified. |
| A4 | No statutory implementation snuck in | No statutory calculation code, live release, promoted fixture, ERI or portal automation. | Complete. |
| A5 | Finance Act conflict reconciled at research level | Clause-level applicability register exists and old categorical exclusion removed. | Complete pending CA: `docs/statutory/FA2026_APPLICABILITY_REGISTER.md` and `.csv`. |
| A6 | Dual-track source baseline exists | Track A and Track B matrices with explicit missing sources. | Complete pending source acquisition/CA: `docs/statutory/DUAL_TRACK_LEGAL_SOURCE_MATRIX.md`. |
| A7 | AY ITR-1 bundle status explicit | Archived versus current-portal discrepancies recorded; activation remains blocked. | Complete pending archive/CA: `docs/statutory/AY2026-27/ITR1_BUNDLE_DISCREPANCY_REPORT_2026-11-23.md`. |
| A8 | TY form/schema status explicit | Public publication check and prohibited-work boundary recorded. | Complete pending publication/CA: `docs/statutory/TY2026-27/FORM_SCHEMA_AVAILABILITY_REGISTER.md`. |

## B. Production-data ingress — hard block before real taxpayer files

| # | Gate | Status |
| --- | --- | --- |
| B1 | OPS-001 backup, restore, key, object and audit recovery implemented and drilled. | **Blocked — not implemented.** |
| B2 | Private off-machine repository/copies approved and restore-tested. | **Blocked — owner deferred remote setup; no push made.** |
| B3 | Production access, secrets, monitoring and runbook approved. | **Blocked — not implemented.** |
| B4 | Authorised-sample handling and anonymisation controls approved. | **Blocked pending owner/CA process and OPS-001.** |
| B5 | Encrypted identity and frozen-package data (date of birth, bank accounts, PAN-bearing payloads, migrations 011–013) has an approved key-custody, rotation and recovery procedure. | **Blocked.** The mechanism exists (field protection with key ids and retired keys, audited decrypts, 503 when keys are unavailable) but no custody or recovery procedure does; see the Encryption keys row of `docs/PRODUCTION_DISASTER_RECOVERY_CHECKLIST.md`. Real identity values must not be entered until this closes. |

## C. Statutory release — hard block before computation/filing claims

| # | Gate | Status |
| --- | --- | --- |
| C1 | Immutable primary/subordinate source bytes archived with hashes and identity checks. | **Blocked.** |
| C2 | CA reviewer decisions recorded for sources, interpretation, calculations and fixtures. | **Blocked.** |
| C3 | Approved golden fixtures exist for the exact framework/period/form. | **Blocked — one reserved AY ITR-1 fixture remains `DRAFT`; none approved.** |
| C4 | Rule metadata and release envelope pass `pnpm validate:rules` with CA approvals. | **Blocked — no live statutory release.** |
| C5 | Official schema/validation/utility pairing archived and CA-approved. | **Blocked for AY; Track B artefacts not published.** |
| C6 | Adapter passes pinned schema and business validation with approved expected JSON. | **Blocked.** |
| C7 | Maker-checker, hash-bound approval and manual-filing boundaries remain enforced. | Engineering mechanism exists; statutory activation remains blocked by C1–C6. |

## Exit decision

- **Engineering Stage 0 baseline:** eligible to exit once the Stage 0A documentation commit is reviewed and committed.
- **Production data ingress:** not eligible.
- **Statutory computation or filing:** not eligible.

No checklist item above may be satisfied by inference, synthetic data, portal metadata or a web page alone.
