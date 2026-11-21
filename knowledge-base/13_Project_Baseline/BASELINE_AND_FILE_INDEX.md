# Project baseline and document control

## Controlling project artefacts

| Artefact | Location | Notes |
| --- | --- | --- |
| Technical specification v1.1 (DOCX) | `SVMD_TaxSuite_Technical_Specification_v2.docx` | Authoritative. SHA-256 `e9dd06f8…571b3c`. |
| Technical specification v1.1 (Markdown) | `../derived/SVMD_TaxSuite_Technical_Specification_v2.md` | Full conversion, tables included. Read this; the DOCX wins on conflict. |
| Engineering backlog v2 (XLSX) | `SVMD_TaxSuite_Engineering_Backlog_v2.xlsx` | Authoritative. 71 tickets / 450 SP across four sheets. SHA-256 `92e6dd0c…15a82e`. |
| Engineering backlog v2 (Markdown, all sheets) | `../derived/SVMD_TaxSuite_Engineering_Backlog_v2.md` | Backlog, Roadmap, Definition of Done, Validation Changes. |
| Backlog CSV working copy | `../../docs/backlog.csv` | Covers only the Backlog sheet; reconciled to the XLSX (71/71 rows, all columns). Differs from the pack's `backlog/backlog.csv`, which is retained unmodified. |
| Engineering starter pack | `SVMD_TaxSuite_Engineering_Starter_v2.zip` | SHA-256 `20b5ef69…c5660`. Unpacked verbatim at `engineering_starter_unpacked/SVMD_TaxSuite_Engineering_Starter_v2/`. |
| Build playbook | `SVMD_TaxSuite_Build_Playbook_v2.docx` | Product/implementation context; derived Markdown in `../derived/`. |
| Research library | `SVMD_TaxSuite_Research_Library_v2.xlsx` | Source register, competitor matrix, automation, tax references, research planning; derived Markdown in `../derived/`. |
| Validation report response | `engineering_starter_unpacked/…/docs/VALIDATION_REPORT_RESPONSE.md` | Accepted v2 changes and outstanding pre-production validation. |

Older v1 documents (`docs/archive/`, `backlog/archive/`) are historical reference only. v2 is controlling unless the project owner approves a later change.

## Known source discrepancies

- `docs/TECHNICAL_SPECIFICATION.md` inside the starter pack is **v1.0** and omits 85 substantive paragraphs present in the v1.1 DOCX. Do not build from it; use the derived v1.1 Markdown.
- The backlog CSV disagrees with the XLSX on dependency cells for `TAX-PGBP-001`, `TAX-PGBP-002`, `ITR-005`, `ITR-006`. **Resolved 2026-11-15 in favour of the XLSX**: the CSV had added `ITR-004` to all four, which inverts the pipeline (ITR-004 exports a package built after ITR-003 validation, and ITR-003 follows the adapter work) and makes pure PGBP engines depend on form serialization. The working copy `docs/backlog.csv` had those edges removed and now matches the workbook exactly. Received pack artefacts are unmodified; the conflict record and rationale are in `../derived/SVMD_TaxSuite_Engineering_Backlog_v2.md`.

## Starter pack contents (17 files, all hash-verified against the zip)

- `README.md` — pack purpose and contents.
- `docs/SVMD_TaxSuite_Technical_Specification_v2.docx` — v1.1 specification (authoritative).
- `docs/TECHNICAL_SPECIFICATION.md` — v1.0 Markdown (superseded).
- `docs/VALIDATION_REPORT_RESPONSE.md` — response to the validation report.
- `docs/DECISION_LOG.md` — architecture decision records, including ADR-014 (NestJS with Express adapter).
- `docs/archive/SVMD_TaxSuite_Technical_Specification_v1.docx` — historical.
- `api/openapi.yaml` — OpenAPI 3.1 contract; working copy at repo `api/openapi.yaml`, currently identical.
- `database/001_initial_schema.sql` — SQL-first initial migration; working copy identical.
- `database/SCHEMA_NOTES.md` — schema constraints and rationale.
- `infra/docker-compose.yml`, `infra/.env.example` — local PostgreSQL/Redis/MinIO; placeholders only.
- `architecture/system.mmd` — Mermaid system diagram.
- `backlog/SVMD_TaxSuite_Engineering_Backlog_v2.xlsx` — backlog workbook.
- `backlog/backlog.csv` — Backlog-sheet export only.
- `backlog/archive/SVMD_TaxSuite_Engineering_Backlog_v1.xlsx` — historical.
- `packages/domain/src/types.ts` — domain contract. Working copy differs only by Prettier formatting.
- `packages/tax-engine/src/interfaces.ts` — engine interfaces. Working copy differs only by the `@taxsuite/domain` import path.

## Project decisions to preserve

- Modular monolith; NestJS + Express adapter.
- React/Next.js frontend, Zustand, React Hook Form, Zod.
- PostgreSQL, Redis + BullMQ, MinIO/S3.
- Pure deterministic tax computation functions using exact decimal arithmetic.
- Effective-dated rules and schema adapter releases.
- Multi-tenant composite key constraints and immutable audit events.
- Human-confirmed extracted facts and maker-checker approval.
- Manual filing/JSON-first; ERI API future gated capability.
- No DPDP-specific implementation work in current project scope per owner's instruction.
