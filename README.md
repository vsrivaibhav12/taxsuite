# SVMD TaxSuite — Workspace

Project workspace for **SVMD TaxSuite**, an Indian income-tax preparation and filing workflow platform (internal CA-firm use first).

**State (2026-11-21):** knowledge base ingested and verified; monorepo builds and passes static checks; migrations `001`–`005` executed against a live PostgreSQL 16 instance (38 tables, RLS forced on 31, server sessions with pre-tenant security-definer lookups) with constraint, cross-firm isolation, session-isolation and workflow-table tests passing; client, tax-case and document/tax-input APIs run against PostgreSQL as the non-superuser `taxsuite_app` role with ETag concurrency, append-only revisions and masked sensitive fields; Keycloak OIDC login, server-managed cookie sessions, CSRF and RBAC enforcement are implemented and integration-tested with a fake provider. The document-to-confirmed-data workflow (upload → scan/quarantine → extraction proposals → reviewer confirmation → reconciliation → frozen input snapshot) is runtime-tested end to end with a generated text PDF parsed by a deterministic pdfjs Form 16 layout parser, including a PARTIAL extraction, job replay and completeness override. **No tax rules, tax computation, return adapters, live Keycloak realm, MinIO/Redis deployment, OCR or CA-approved golden cases exist yet.**

## Repository layout

| Path                                                                                 | Contents                                                                                                                           |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                                                                           | Next.js 16 / React 19 shell (`http://127.0.0.1:3000`) with a document review workspace at `/review/[documentId]`                   |
| `apps/api`                                                                           | NestJS 12 (Express, ESM) API, `/api/v1` prefix, OIDC login, clients, tax cases, documents, extraction review and tax inputs        |
| `apps/worker`                                                                        | BullMQ worker with `document.extract` and `system.echo` processors; unregistered jobs fail visibly                                 |
| `packages/domain`                                                                    | Shared domain contracts (decimal-string money, legal framework, case/fact types)                                                   |
| `packages/application`                                                               | Client/case/session/document/extraction/tax-input services, RFC 9457 problem-details, upload intents, job lifecycle                |
| `packages/security`                                                                  | OIDC client, sessions/token hashing, field protection, RBAC matrix, tenant context                                                 |
| `packages/storage`                                                                   | `ObjectStorage` port with filesystem and S3-compatible adapters                                                                    |
| `packages/tax-engine`                                                                | Decimal money/rounding, calculation trace, effective-date routing; **no tax computation**                                          |
| `packages/tax-rules`                                                                 | Canonical rule-metadata schema/validator, release lock; **no rule data**                                                           |
| `packages/qa-fixtures`                                                               | Golden-case registry schema/validator, PAN and hash checks, secure case intake; **0 cases**                                        |
| `packages/itr-adapters`                                                              | Approved-adapter registry, empty until a schema release is signed off                                                              |
| `packages/validation`                                                                | Schema-release pin and validator types, empty until ITR-001                                                                        |
| `packages/document-ingestion`                                                        | Extractor contract with source locators/confidence/version, deterministic pdfjs Form 16 text parser and synthetic executor         |
| `packages/integrations`                                                              | Integration descriptors; ERI gateway explicitly disabled                                                                           |
| `packages/database`                                                                  | `pg` pool factory, tenant helpers and the SQL migration runner                                                                     |
| `packages/api-client`                                                                | Types generated from `api/openapi.yaml` plus `openapi-fetch` client                                                                |
| `database/`                                                                          | Migrations `001` schema, `002` tenant RLS, `003` sessions/OIDC, `004` document workflow/provenance and `005` document intelligence |
| `api/openapi.yaml`                                                                   | OpenAPI 3.1 contract copied from the v2 starter                                                                                    |
| `infra/`                                                                             | Docker Compose for PostgreSQL, Redis and MinIO (development only)                                                                  |
| `scripts/`                                                                           | Embedded PostgreSQL harness, app-role bootstrap and RLS role SQL                                                                   |
| `docs/backlog.csv`                                                                   | 71-ticket, 450-point engineering backlog                                                                                           |
| `docs/RBAC.md`, `docs/ITR1_VERTICAL_SLICE_PLAN.md`, `docs/BACKLOG_RECONCILIATION.md` | Proposed RBAC, first ITR-1 slice plan, ticket-by-ticket evidence register                                                          |
| `docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`                                             | CA submission pack: five-case first batch, anonymisation, attestation and intake workflow                                          |
| `docs/WAVE1_DOCUMENT_WORKFLOW_CHECKPOINT_2026-11-21.md`                              | Runtime evidence for the document-to-confirmed-data slice versus contract-only features                                            |
| `architecture/system.mmd`                                                            | Mermaid system diagram                                                                                                             |
| `knowledge-base/`                                                                    | Authoritative project knowledge base (see below)                                                                                   |

`packages/ui-kit` from the target layout is deferred to the first guided-workflow ticket (WF-001A) so the repository does not carry an empty UI package.

## Requirements

- Node.js ≥ 22.12 (verified on 26.13.0)
- pnpm 12.21.0 (`packageManager` pins it; `corepack enable pnpm` or `npm i -g pnpm@12.21.0`)
- PostgreSQL 16 for migrations and integration tests. Either the Compose stack in `infra/` or the embedded harness in `scripts/dev-db.mjs` (used here because Docker is unavailable). Redis and MinIO are still required for the worker and object storage; neither was exercised in this environment.

## Commands

```bash
pnpm install
pnpm build        # turbo: all apps and packages
pnpm typecheck
pnpm test
pnpm validate:rules
pnpm validate:fixtures
pnpm validate:openapi
pnpm generate:api      # regenerate packages/api-client/src/schema.d.ts
pnpm import:case       # import an attested, anonymised golden case (see below)
pnpm lint
pnpm format:check

pnpm dev          # web + API (packages must build first; turbo handles this)
pnpm dev:worker   # worker only; requires REDIS_URL
```

API defaults to `127.0.0.1:3001` (`API_HOST`, `API_PORT`). Web defaults to port 3000. Health: `GET /api/v1/health`.

### Local services and database migration

With Docker (standard path):

```bash
cd infra
cp .env.example .env     # replace every sample secret
docker compose up -d

export DATABASE_URL='postgresql://taxsuite:...@localhost:5432/taxsuite'
pnpm db:migrate
pnpm db:dev:bootstrap    # create the non-superuser taxsuite_app role (uses DATABASE_URL as admin)
```

Without Docker (the path executed in this environment):

```bash
pnpm db:dev:up           # start embedded PostgreSQL 16 on 127.0.0.1:55432
pnpm db:migrate          # apply database/001–005 in order
pnpm db:dev:bootstrap    # create taxsuite_app (non-superuser, no BYPASSRLS)
DATABASE_APP_URL='postgresql://taxsuite_app:taxsuite_app_dev_password@127.0.0.1:55432/taxsuite' \
  pnpm db:test           # RLS and constraint integration tests
pnpm db:dev:status       # running | stopped
pnpm db:dev:reset        # destroy and re-create the dev cluster
pnpm db:dev:down         # stop
```

`pnpm db:dev:url` prints the owner and application connection strings. The migration runner (`packages/database/src/migrate.ts`) applies `database/*.sql` in filename order, records SHA-256 checksums in `schema_migrations`, takes a PostgreSQL advisory lock, and runs each file in its own transaction; editing an already-applied migration is rejected. Migration `002_row_level_security.sql` enables and forces RLS with 27 policies; the composite firm/client foreign keys, `updated_at` triggers and active-document dedupe index are in `001`. Migration `003_sessions_and_oidc.sql` adds `user_sessions` (RLS forced on `firm_id`) and two narrow `SECURITY DEFINER` lookups used before a tenant exists: session-by-token-hash and login-time membership discovery. Migration `004_document_workflow_and_input_provenance.sql` adds upload-intent tokens, extraction-run job binding, append-only `tax_input_revisions` and immutable `input_snapshots`, with RLS forced on both new tables. Migration `005_document_intelligence.sql` adds scan state (`QUARANTINED`/`SCAN_FAILED` document statuses, `scan_status`, `scan_engine`, `scan_completed_at`, `scan_details_json`), job heartbeat/lease/timeout/replay columns with an active-content-unique partial index, append-only `extracted_fact_history`, reconciliation resolution fields and the extraction/snapshot/reconciliation revision entity types. Because migration `003`'s functions read `FORCE`-RLS tables, the migration role must be superuser or have `BYPASSRLS`; the embedded development role satisfies this. Integration tests must connect as `taxsuite_app`: a superuser bypasses RLS and the suite refuses to run as one.

### Authentication configuration

The API is closed until an OIDC provider is configured or a test resolver is injected. Production-style values:

```bash
export OIDC_ISSUER='https://keycloak.internal/realms/taxsuite'
export OIDC_CLIENT_ID='taxsuite-api'
export OIDC_CLIENT_SECRET='...'          # confidential client; omit only for a public client
export OIDC_REDIRECT_URI='https://taxsuite.internal/api/v1/auth/callback'
export OIDC_REALM='taxsuite'             # defaults to OIDC_ISSUER
export SESSION_COOKIE_SECURE='true'      # default true when NODE_ENV=production
export SESSION_TTL_MINUTES='480'
export SESSION_IDLE_MINUTES='30'
```

Flow: `GET /api/v1/auth/login` redirects to Keycloak with state, nonce and PKCE; `GET /api/v1/auth/callback` verifies the ID token and issues `HttpOnly` session and readable CSRF cookies; unsafe requests must echo `x-csrf-token`; `POST /api/v1/auth/logout` revokes the server session; `GET /api/v1/auth/me` returns the resolved identity. Only SHA-256 hashes of the session and CSRF tokens are stored. Users must be provisioned in `app_users` with `oidc_realm`/`oidc_subject` and exactly one active firm membership; unknown subjects are never auto-provisioned. See [`docs/RBAC.md`](docs/RBAC.md).

The worker needs `REDIS_URL`; without it, startup fails with a validation error rather than silently idling. `document.extract` and the non-tax `system.echo` processor are registered; any other job is failed with a "no processor implemented" error (visible in BullMQ, not acknowledged). The API defaults to `QUEUE_DRIVER=inline`, which runs `document.extract` in-process and writes the same `background_jobs` row; `QUEUE_DRIVER=bullmq` requires `REDIS_URL`. Object storage defaults to `STORAGE_DRIVER=filesystem` under `STORAGE_ROOT`; `STORAGE_DRIVER=s3` requires `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`. `SCANNER_DRIVER` selects content scanning: `signature` (deterministic development scanner, default in tests) or `unconfigured` (fails closed so every upload stays quarantined). Documents are retained only after a `CLEAN` scan; `INFECTED` and `FAILED` results quarantine the document and delete retained bytes. **Neither Redis, MinIO nor a production AV engine was available in this environment**: the S3, BullMQ and S3-backed storage adapters are unit-tested but have not run against a live service.

## What is implemented

| Backlog area                                   | State                                                                                                                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PLAT-001 monorepo                              | Scaffolded: strict TypeScript, pnpm workspaces, Turborepo, ESLint, Prettier, Vitest, GitHub Actions workflow                                                            |
| PLAT-002 local infrastructure                  | Compose file present but not exercised (Docker unavailable); embedded PostgreSQL 16 harness used instead and verified                                                   |
| PLAT-003 migration pipeline                    | Implemented **and executed**: `001`–`005` applied, 38 tables, 31 forced-RLS tables, checksums recorded, constraint/RLS/session/workflow tests passing                   |
| PLAT-004 API conventions                       | Implemented and runtime-verified: correlation IDs, `application/problem+json`, stable error codes, 5xx redaction                                                        |
| OpenAPI/client                                 | Contract passes Redocly lint (4 justified ignores); 75 operations; typed client generated; 6 contract tests                                                             |
| DB-001 schema patch                            | **Done**: FX columns, `updated_at` triggers and active-document dedupe index in `001`, plus `002` RLS, all executed on live PostgreSQL                                  |
| SEC-001/002                                    | Keycloak OIDC login, hashed server sessions, CSRF, revocation, RBAC and maker-checker enforced; **no live realm or golden cases yet**                                   |
| CASE client/case slice                         | Services, PostgreSQL repositories, Zod-validated APIs, ETag concurrency and 36 API tests against `taxsuite_app`                                                         |
| Document workflow (DOC-001/002/003, JOB-001)   | Upload intent → scan/quarantine → registration → extraction proposals → reviewer confirmation; runtime-tested with real PDF bytes; S3/BullMQ adapters unexercised       |
| Document intelligence (IMP-002, DOC-004)       | Deterministic pdfjs Form 16 text parser (one layout, PARTIAL supported), append-only fact history, reviewer UI at `/review/[documentId]`; no OCR; UI not browser-tested |
| Tax inputs (API-001, TAX-002, REC-001/002/003) | Income/deduction/credit/election CRUD with ETag and revisions, two reconciliation types, per-item resolution and immutable v2 snapshots with completeness overrides     |
| Rule metadata contract                         | Canonical JSON Schema, generated types, validator, 13 tests and release lock; **no tax rules exist**                                                                    |
| TAX-001 money/trace/routing                    | Decimal primitives, trace builder and effective-dated routing implemented; **no tax provisions**                                                                        |
| ITR/REV/FILE                                   | ITR mapping, approval and filing remain blocked contracts; maker-checker logic only                                                                                     |
| QA-001A..C golden cases                        | Registry, validator and secure intake CLI implemented; **0 of 25 cases**; needs CA-selected, anonymised historical cases and sign-off                                   |

Tax-specific rules from `knowledge-base/11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md` apply: no legal guessing, no mixing Act 1961 and Act 2025 periods, decimal strings for money, effective-dated rule releases, pinned schema hashes, manual filing only.

### Rule metadata contract

`packages/tax-rules/src/rule-metadata.schema.json` is the single canonical rule-metadata schema; its TypeScript types are generated and its authoring template is `knowledge-base/11_AI_Operating_Instructions/RULE_METADATA_TEMPLATE.yml`. Rule files go in `packages/tax-rules/rules/<rule_id>.yml`. `pnpm validate:rules` enforces the schema, framework/period consistency, status gates (source hashes, CA reviewer, golden fixtures) and the released-rule hash lock. No rule files exist yet: authoring one without verified legal sources and CA-approved fixtures is prohibited by R1/R2/R9.

### Golden fixture registry

`packages/qa-fixtures/src/fixture-manifest.schema.json` defines the QA-001 manifest; cases live at `packages/qa-fixtures/cases/<fixture_id>/manifest.yml`. `pnpm validate:fixtures` enforces status gates, referenced-file SHA-256 values, path containment and a PAN-shaped-value scan, and reports coverage against the 25-case initial target. **No case data exists**: QA-001A selection, QA-001B anonymisation and QA-001C expected-result sign-off require the CA reviewer. Never add real client data or an invented expected result.

`pnpm import:case` (`packages/qa-fixtures/scripts/import-case.ts`) copies an attested source set into a case directory, hashes every file, writes an `ANONYMISED` manifest with no expected result, and refuses symlinks, path escapes, unsupported extensions, files over 25 MiB, sets over 100 MiB, and any PAN-shaped value. It requires an attestation reference and the confirming reviewer. Import is not approval: the case stays unusable for computation until a CA approves expected results.

### ITR-1 legal source coverage

[`knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR-1_LEGAL_SOURCE_MATRIX.md`](knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR-1_LEGAL_SOURCE_MATRIX.md) maps the provision-level sources needed for a first ITR-1 release (s.139, 140A, 234A/B/C/F, salary heads, house property, Chapter VI-A, 87A, 115BAC and the 1961/2025 framework split). Every row records issuer, date, URL, hash and verification status; blocked sources are marked, not guessed. Material findings: the enacted Finance Act 2025 was retrieved on 2026-11-21 from the official e-Gazette (`CG-DL-E-29032025-262125`, Act No. 7 of 2025, 90 pages, SHA-256 recorded) and archived at `knowledge-base/03_Finance_Acts/Finance_Act_2025.pdf`; the consolidated 1961 Act and principal 1962 Rules are still blocked (HTTP 403, no bypass attempted). The ITR-1 JSON schema is the **30 June 2026** V1.1 release (SHA-256 `6a0ef9f6…48ce763`, draft-04); the **13 August 2026** release is ITR-2 and is excluded. Validation rules are V1.0 (15 May 2026, SHA-256 `fd0e447a…03a100a`), the schema-change document V1.1 has not been collected and offline utility v1.2.5 (16 October 2026) is a portal snapshot only. `ITR1_RELEASE_PROVENANCE.json` keeps `activation_allowed: false` until the CA reviewer approves the exact four-artefact pairing; no adapter work may start before that.

### First ITR-1 vertical slice

[`docs/ITR1_VERTICAL_SLICE_PLAN.md`](docs/ITR1_VERTICAL_SLICE_PLAN.md) defines the first end-to-end path (Client → Tax Case → Collection → Reconciliation → Computation → Regime Comparison → ITR Mapping → Validation → CA Review → JSON Export), seven stages with owning tickets, acceptance tests A1–A14, data rules and five external gates (G1 identity, G2 legal sources, G3 schema pairing, G4 golden evidence, G5 approval model). ITR-2 capital-gains work stays deferred until this slice passes acceptance.

### Security foundation

[`docs/RBAC.md`](docs/RBAC.md) documents the six-role matrix (ADMIN, PARTNER, TAX_PREPARER, REVIEWER, AUDITOR, READ_ONLY) and the enforcement layers: global session and permission guards, cookie sessions with CSRF, AsyncLocalStorage tenant context, database RLS through the non-superuser role, and maker-checker bound to the payload hash. Keycloak is the selected provider (ADR-021); the OIDC authorization-code flow with PKCE and ID-token/nonce verification is implemented and tested against a fake provider. No live realm is connected, so without OIDC configuration every workflow request fails closed with `401`. Maker-checker rejects self-approval, non-`PENDING_APPROVAL` states and any payload change after approval.

### Backlog reconciliation

[`docs/BACKLOG_RECONCILIATION.md`](docs/BACKLOG_RECONCILIATION.md) records all 71 tickets with wave, status and the evidence or remaining work for each. Done is applied only where the acceptance criteria pass, automated tests exist, runtime behaviour was verified and documentation updated (CA approval where relevant): DB-001, DOC-001, DOC-002, DOC-003, TAX-002 and REC-003. JOB-001, DOC-004 and IMP-002 remain In Progress with named gaps (live BullMQ/worker, browser-tested UI and OCR respectively). Three tickets are externally blocked: QA-001A and QA-001C (CA input), ERI-001 (official ERI authorisation). [`docs/WAVE1.5_DOCUMENT_INTELLIGENCE_CHECKPOINT_2026-11-21.md`](docs/WAVE1.5_DOCUMENT_INTELLIGENCE_CHECKPOINT_2026-11-21.md) reports the ticket-level acceptance results and separates runtime evidence from contract-only features.

## Knowledge base

The authoritative project knowledge base is [`knowledge-base/`](knowledge-base/), imported from `SVMD_TaxSuite_AI_Knowledge_Base.zip` with structure preserved. All 74 files in [`LOCAL_FILE_CHECKSUMS.sha256`](knowledge-base/LOCAL_FILE_CHECKSUMS.sha256) verify.

### Start here

1. [`knowledge-base/README.md`](knowledge-base/README.md) — package scope, folder map, caveats.
2. [`knowledge-base/11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md`](knowledge-base/11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md) — controlling operating rules (summarized in [`AGENTS.md`](AGENTS.md)).
3. [`knowledge-base/13_Project_Baseline/BASELINE_AND_FILE_INDEX.md`](knowledge-base/13_Project_Baseline/BASELINE_AND_FILE_INDEX.md) — controlling v2 artefacts and preserved project decisions.
4. [`knowledge-base/10_Source_Register/SOURCE_HIERARCHY.md`](knowledge-base/10_Source_Register/SOURCE_HIERARCHY.md) — legal authority and conflict handling.
5. [`knowledge-base/10_Source_Register/KNOWN_GAPS_AND_RESEARCH_BACKLOG.md`](knowledge-base/10_Source_Register/KNOWN_GAPS_AND_RESEARCH_BACKLOG.md) — gaps that block production features.

### Folder map

| Folder                                | Purpose                                                                     |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `01_Legislation`                      | 1961 Act and 2025 Act primary-law source inventory                          |
| `02_Rules`                            | 1962 and 2026 Rules plus amendment coverage                                 |
| `03_Finance_Acts`                     | Finance Acts / annual amendments                                            |
| `04_Forms_and_Schemas`                | AY 2026-27 ITR schemas, validation documents, change notes                  |
| `05_New_Act_Forms_2026`               | Form 26, 145, 146 and new-Act forms research                                |
| `06_Circulars_Notifications`          | CBDT circulars, notifications, Gazette amendment register                   |
| `07_Transition_Guidance`              | Section 536 savings, transition matrix                                      |
| `08_ERI_and_Technical_Specs`          | ERI / API and portal technical documentation                                |
| `09_Calculators_and_Reference_Tables` | Official calculators, rates, thresholds, RPU/FVU references                 |
| `10_Source_Register`                  | Machine-readable source manifest and provenance                             |
| `11_AI_Operating_Instructions`        | Agent system prompt, legal routing, rule/QA protocols                       |
| `12_Competitor_and_Workflow_Research` | Workflow benchmarks and automation boundaries                               |
| `13_Project_Baseline`                 | Approved v2 spec, backlog, playbook, research workbook, engineering starter |

### Derived Markdown

Binary project documents were converted for review; the originals remain authoritative:

- [`knowledge-base/derived/SVMD_TaxSuite_Build_Playbook_v2.md`](knowledge-base/derived/SVMD_TaxSuite_Build_Playbook_v2.md) — full Build Playbook conversion.
- [`knowledge-base/derived/SVMD_TaxSuite_Research_Library_v2.md`](knowledge-base/derived/SVMD_TaxSuite_Research_Library_v2.md) — all 14 workbook sheets, including sources, backlog, automation map, QA matrix and risks.
- [`knowledge-base/derived/SVMD_TaxSuite_Technical_Specification_v2.md`](knowledge-base/derived/SVMD_TaxSuite_Technical_Specification_v2.md) — full DOCX v1.1 conversion, including tables. The starter-pack `docs/TECHNICAL_SPECIFICATION.md` is v1.0 and superseded.
- [`knowledge-base/derived/SVMD_TaxSuite_Engineering_Backlog_v2.md`](knowledge-base/derived/SVMD_TaxSuite_Engineering_Backlog_v2.md) — all four workbook sheets (Backlog, Roadmap, Definition of Done, Validation Changes). The CSV covers only the Backlog sheet; its four spurious `ITR-004` dependency edges were removed on 2026-11-15 and `docs/backlog.csv` now matches the workbook exactly.

### Official source retrieval

`python knowledge-base/tools/fetch_official_sources.py` was run on 2026-11-15: **18 documents downloaded**, **6 failed with HTTP 403** from `incometaxindia.gov.in` (consolidated Acts, Rules 2026, Finance Act 2026, transition FAQ, Rule 220 PDF), and **27 catalogue/HTML items skipped for manual review**. The script does not bypass portal restrictions. That run is archived as [`download_log_2026-11-15.json`](knowledge-base/10_Source_Register/download_log_2026-11-15.json). The 403 sources must be retrieved manually from an authorised browser session and archived with hashes.

On 2026-11-21 the primary-law fetch was retried (manifest run in [`download_log.json`](knowledge-base/10_Source_Register/download_log.json); broader attempts in [`retrieval_retry_2026-11-21.json`](knowledge-base/10_Source_Register/retrieval_retry_2026-11-21.json)). The CBDT host still returned HTTP 403 for the consolidated Acts, Rules 2026 and Finance Act 2026, and no bypass was attempted. The enacted Finance Act 2025 was obtained from the official e-Gazette and its identity verified by rendering page 1; the principal Rules 1962 chain and the consolidated Act 1961 remain open (LSR-ITR1-01/04/05).

Downloaded AY 2026-27 artefacts under `knowledge-base/04_Forms_and_Schemas/AY_2026_27/` include ITR-1..7 JSON schemas, validation-rule PDFs and schema-change documents. They are reference material only: no adapter may run until the exact release is pinned and CA-approved.

### What is not embedded

- Acts, Rules, forms, schemas, validation documents and utility ZIPs are indexed by URL, not stored as full text. Run the fetch script, then record hashes and review the log.
- `SVMD_TaxSuite_Technical_Specification_v2.docx` and `SVMD_TaxSuite_Engineering_Backlog_v2.xlsx` are stored as binaries and now have full derived Markdown; the binaries remain authoritative.

## Verification status

Verified in this environment on 2026-11-15:

- Starter pack — zip SHA-256 `20b5ef69…c5660`; all 17 extracted files hash-match `knowledge-base/13_Project_Baseline/engineering_starter_unpacked/`; `packages/domain` and `packages/tax-engine` differ only by Prettier formatting and the `@taxsuite/domain` import path.
- `pnpm install` — 14 workspace projects, lockfile generated.
- `pnpm build` — 14/14 Turbo tasks (Next.js production build, NestJS ESM compile, all packages).
- `pnpm typecheck` — 19/19 tasks.
- `pnpm test` — 121 tests passed, 1 skipped, across nine suites: security 20, tax-engine 17, application 24, document-ingestion 8, qa-fixtures 21 (+1 Windows-only symlink case skipped), worker 3, tax-rules 13, API contract 4, database integration 11 (the database suite is skipped unless `DATABASE_APP_URL` points at a non-superuser role).
- PostgreSQL execution — `pnpm db:dev:reset` → `pnpm db:dev:up` → `pnpm db:migrate` (001 then 002, checksums `5d7eb4c6…`, `4a8afbe7…`) → `pnpm db:dev:bootstrap` → `pnpm db:test` completed twice (initial and from an empty cluster); the live database has 35 tables including the migration ledger, and 27 `FORCE ROW LEVEL SECURITY` policies; the integration suite proves composite-FK rejection, `updated_at` trigger behaviour, the active-document partial index, fail-closed RLS and cross-firm read/write denial. `db:dev:reset` stops a cluster left running by another process before deleting it.
- `pnpm validate:rules` — schema/validator CLI exercised against synthetic draft, invalid and released-then-modified rules; no production rule files exist.
- `pnpm validate:fixtures` — registry CLI and intake CLI exercised against synthetic cases, hash mismatch, path escape and PAN detection; **0 production fixtures exist**, 0 of 25.
- `pnpm validate:openapi` — contract valid (58 Redocly warnings, no errors); `packages/api-client/src/schema.d.ts` generated from it.
- `pnpm lint` and `pnpm format:check` — clean.
- API runtime — `GET /api/v1/health` 200; inbound correlation ID echoed; invalid ones replaced; unknown route returns contract-valid `application/problem+json`; `X-Powered-By` disabled.
- Web runtime — Next.js production server 200 with expected title.
- Worker runtime — missing `REDIS_URL` fails fast; the `system.echo` processor and unknown-job failure are unit-tested.
- Case intake — importing an attested source set produces a schema-valid `ANONYMISED` manifest with hashes; PAN, traversal and unsupported-file inputs are rejected and cleaned up.

Re-verified on 2026-11-21 (Wave 1.5):

- PostgreSQL — migrations `001`–`005` applied to the embedded cluster; 38 application tables, 31 with forced RLS; migration `005` columns, history table and active-content index confirmed by query.
- API integration — 41 tests in five suites pass against `taxsuite_app`: scan/quarantine/deletion, real text-PDF extraction ending `PARTIAL`, job retry → `DEAD_LETTER` → replay with idempotency, reconciliation `If-Match` resolution, completeness blockers with stable override token, v2 snapshots and cross-firm 404s.
- Packages — security 41 tests (including the five scanner tests), document-ingestion 13 tests.
- Full workspace — `pnpm test` with `DATABASE_APP_URL` set: 10 packages, 183 passed, 1 skipped. `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm validate:rules`, `pnpm validate:fixtures` and `pnpm validate:openapi` all pass.
- Contract — 75 operations; typed client regenerated; six contract tests, including unauthenticated download rejection.
- Web — `pnpm --filter @taxsuite/web typecheck` and `next build` pass with `/review/[documentId]`; the workspace was not exercised in a browser (no live identity-provider session).

Not verified:

- Docker Compose stack; a live Redis/BullMQ connection; MinIO/S3 object storage; a production antivirus engine (only the deterministic signature scanner ran); PostgreSQL/object-storage backup and restore.
- Connection to a live Keycloak realm or configured MFA. OIDC login, server-side sessions with revocation, CSRF, and the global authorization guard are implemented and tested against a fake provider.
- Any tax computation, form mapping, official validation, review/export or filing behaviour — none is implemented.
- Server-side use of the generated API client against a running API (contract tests call the Nest app directly via supertest).

## Next steps

1. Owner decisions: Keycloak realm/client/redirect configuration, session lifetime confirmation (defaults 480 minutes absolute / 30 minutes idle), MFA method policy and whether `REVIEWER` may confirm extracted facts alone — see [`docs/RBAC.md`](docs/RBAC.md).
2. Legal sources: obtain the consolidated Income-tax Act 1961, the principal Rules 1962 and its amendment chain, and Finance Act 2026 through an authorised browser session (CBDT host blocks automated retrieval); map Finance Act 2025 provisions to commencement dates and obtain CA sign-off (LSR-ITR1-01/02/04/05). Confirm the ITR-1 schema V1.1 / validation V1.0 pairing.
3. CA owner selects and attests 25 anonymised cases (QA-001A/B); CA reviewer signs expected results (QA-001C) before any rule or fixture is used as truth. The first five-case batch and its intake rules are specified in [`docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`](docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md).
4. Wire object storage (MinIO/S3) and the BullMQ adapter so DOC-001/DOC-002/JOB-001 move from contract to runtime; replace the signature scanner with a real AV engine behind the same interface; add OCR as a separately flagged fallback.
5. Only after gates G1–G5: implement ITR-1 rule releases, adapters, official validation, review/export and the end-to-end slice in [`docs/ITR1_VERTICAL_SLICE_PLAN.md`](docs/ITR1_VERTICAL_SLICE_PLAN.md). ITR-2 remains deferred.
