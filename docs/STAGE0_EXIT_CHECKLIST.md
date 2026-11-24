# Revised Stage 0 exit checklist

Status: **Revised 2026-11-24 for Stage 0A legal reconciliation and Stage 0B control-plane delivery.**
Purpose: separate the engineering Stage 0 baseline, Stage 0B evidence workflow, production-data readiness and statutory release readiness.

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

## B. Stage 0B control plane — engineering delivered, evidence still required

| # | Gate | Required evidence | Status |
| --- | --- | --- | --- |
| B1 | Source Evidence Vault | Firm-scoped immutable source records with archive, identity and CA-confirmation states. | Implemented in migration 014, application service, API and `/control`; no source is promoted by record creation alone. |
| B2 | CA Decision Register | Independent reviewer/partner decisions with requester self-decision blocked. | Implemented and service-tested; actual Q1–Q20 decisions remain pending the CA. |
| B3 | Golden-case intake | Authorisation, anonymisation attestation, independently derived expected values and CA approval workflow. | Implemented; actual authorised cases remain pending owner/CA intake. |
| B4 | Release readiness dashboard | Computed source, decision, golden-case and recovery blockers. | Implemented at `/control` and `/api/v1/control-plane/readiness`. |
| B5 | Recovery evidence controls | OPS-001 controls record status, evidence, tester and timestamp. | Implemented; actual off-machine backup/restore work remains blocked/unfinished. |
| B6 | Node 22 PDF investigation | Existing timeout preserved and headed-only PDF scenario rerun on Node 22.12.0. | Result recorded in `docs/STAGE0B_CONTROL_PLANE.md`; evidence is not inferred from other runtimes. |
| B7 | Stage 0B full verification | `pnpm verify` passes with migration 014 and control-plane tests. | Complete: 834 unit/integration tests passed with 1 skipped; 96 browser tests passed with 1 headed-only skip. |

## C. Production-data ingress — hard block before real taxpayer files

| # | Gate | Status |
| --- | --- | --- |
| C1 | OPS-001 backup, restore, key, object and audit recovery implemented and drilled. | **Blocked — not implemented.** |
| C2 | Private off-machine repository/copies approved and restore-tested. | **Blocked — owner deferred remote setup; no push made.** |
| C3 | Production access, secrets, monitoring and runbook approved. | **Blocked — not implemented.** |
| C4 | Authorised-sample handling and anonymisation controls approved. | **Blocked pending owner/CA process and OPS-001.** |

## D. Statutory release — hard block before computation/filing claims

| # | Gate | Status |
| --- | --- | --- |
| D1 | Immutable primary/subordinate source bytes archived with hashes and identity checks. | **Blocked.** |
| D2 | CA reviewer decisions recorded for sources, interpretation, calculations and fixtures. | **Blocked.** |
| D3 | Approved golden fixtures exist for the exact framework/period/form. | **Blocked — Stage 0B intakes are workflow records, not approved QA fixtures.** |
| D4 | Rule metadata and release envelope pass `pnpm validate:rules` with CA approvals. | **Blocked — no live statutory release.** |
| D5 | Official schema/validation/utility pairing archived and CA-approved. | **Blocked for AY; Track B artefacts not published.** |
| D6 | Adapter passes pinned schema and business validation with approved expected JSON. | **Blocked.** |
| D7 | Maker-checker, hash-bound approval and manual-filing boundaries remain enforced. | Engineering mechanism exists; statutory activation remains blocked by D1–D6. |

## Exit decision

- **Engineering Stage 0 baseline:** complete.
- **Stage 0B control-plane implementation:** delivered, pending final verification and the Node 22 evidence note.
- **Stage 0B exit:** blocked until source evidence, named CA decisions, five golden-case approvals and OPS-001 evidence are real.
- **Production data ingress:** not eligible.
- **Statutory computation or filing:** not eligible.

No checklist item above may be satisfied by inference, synthetic data, portal metadata or a web page alone.
