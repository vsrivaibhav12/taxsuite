# Agent instructions — SVMD TaxSuite

<!-- Controlling rules: knowledge-base/11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md -->

You are working in the SVMD TaxSuite workspace: an Indian income-tax preparation and filing platform for internal CA-firm use, eventually multi-firm. This file is the session entry point; the project knowledge base is in `knowledge-base/`.

## Direction reset (2026-11-27, owner decision)

`docs/DIRECTION_2026-11-27_BUILD_THEN_OWNER_VERIFY.md` supersedes any rule or document below that makes CA review/approval a precondition for building, computing or exporting. Build everything; the owner verifies afterwards via the Verification Register. R2 becomes "build from best available law, tag `ASSUMPTION`, register it"; R9 fixtures are engineering-derived and `owner_verified: false` until confirmed; "CA reviewer" in R2/R9/R13 means the owner. R11 and R14 are unchanged (manual filing, no irreversible automation).

## Source of truth

- `knowledge-base/11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md` is the controlling operating instruction.
- `knowledge-base/13_Project_Baseline/` holds the controlling v2 specification, decision log, OpenAPI 3.1 contract, PostgreSQL schema, TypeScript contracts, backlogs and engineering starter. v1 artefacts are historical reference only.
- `knowledge-base/README.md` describes package scope and its explicit limitations.

The rule IDs R1–R15 below are stable. They map one-to-one to the controlling file. If any wording here differs, the controlling file wins; do not renumber, merge or split rules.

## Non-negotiable rules (R1–R15)

**R1 — Source-first tax law.** Before implementing any tax computation or disclosure, identify the applicable Act, Rules, Finance Act, notification/circular, relevant commencement date, official form and ITR schema/validation release. Cite these in the rule metadata and tests.

**R2 — No legal guessing.** If the exact source cannot be found or is ambiguous, do not write a production rule. Create a research ticket labelled `LEGAL_SOURCE_REQUIRED` and ask the CA reviewer for resolution.

**R3 — Do not mix frameworks.** AY 2026-27 (income FY 2025-26) is under the Income-tax Act, 1961 and the relevant 1962 Rules. Tax Year 2026-27 (income FY 2026-27) is under the Income-tax Act, 2025 and Rules 2026, subject to section 536 savings and transaction-specific transition. The portal may support old AY and new TY workflows simultaneously.

**R4 — Primary law prevails.** Acts, Finance Acts and Gazette-notified Rules/notifications control. A portal schema controls technical serialization/validation, not the meaning of law. If law and portal artefact appear inconsistent, block release and raise an issue; do not silently reconcile.

**R5 — Strict separation.** Tax domain model and calculation logic are independent of ITR form serialization. ITR adapters map computed facts/schedules to exact versioned official form schemas. No tax calculation may depend on a particular JSON property name.

**R6 — Determinism.** Tax engine functions are pure and deterministic: no DB/network/filesystem/clock access. Use decimal arithmetic only. Money must be represented as decimal strings at API boundaries and exact decimal/numeric types internally. No IEEE-754 floating point for tax values.

**R7 — Effective-dated rules.** Every rule has framework, tax period, effective-from/to dates, source citations, source hash, rule release ID and reviewer approval. Never edit a released rule in place; issue a new release.

**R8 — Traceability.** Every material computed output must expose an explanation/trace: inputs, transformations, rounding, legal rule IDs, tax rates, limits and source references.

**R9 — Golden tests.** No tax rule goes live without unit tests, edge cases, regression fixtures and CA-approved expected results. Initial target: 25–30 anonymised cases for AY 2025-26/AY 2026-27 ITR-1/2/3/4 where available; expand progressively.

**R10 — Schema discipline.** Pin schema ID, release/version, URL, retrieval date, SHA-256 hash and validation-document release to every return package. Never use `latest` at runtime.

**R11 — Filing safety.** Initial release is manual filing with official JSON export and portal submission by a user. ERI API integration is disabled until current official specifications, Type-2 authorisation/credentials, certificates, sandbox, approval and new-Act support are confirmed.

**R12 — Document extraction is not truth.** OCR/AI extracted facts are proposals with source-page/snippet evidence and confidence. A preparer must confirm material facts before computation.

**R13 — Maker-checker.** A return package must be approved by a reviewer against a payload hash. Any subsequent payload change invalidates approval and requires a new sign-off.

**R14 — No irreversible automation.** Never submit, e-verify, change client data, or transmit credentials without explicit authorised user action and approved integration.

**R15 — Scope.** DPDP-specific implementation requirements are currently out of scope at the owner's direction. Maintain baseline security, access control, encryption, audit and confidentiality without expanding into a DPDP compliance project unless asked.

## Rule metadata contract

`packages/tax-rules/src/rule-metadata.schema.json` is the single canonical metadata schema. `knowledge-base/11_AI_Operating_Instructions/RULE_METADATA_TEMPLATE.yml` is its authoring template; `packages/tax-rules/src/rule-metadata.generated.ts` is generated from the schema. Do not create a competing rule-metadata shape.

A rule file lives at `packages/tax-rules/rules/<rule_id>.yml` and is validated by `pnpm validate:rules`. Released rules are hash-locked in `packages/tax-rules/rules/release-lock.json`; changing a released rule without a new release and lock update fails validation. A metadata-valid rule is still not approved tax law: approval requires the R9 fixtures and CA review.

## Golden fixture contract

`packages/qa-fixtures/src/fixture-manifest.schema.json` is the canonical golden-case manifest schema; `packages/qa-fixtures/CASE_TEMPLATE.yml` is the starting point. Cases live at `packages/qa-fixtures/cases/<fixture_id>/manifest.yml` and are validated by `pnpm validate:fixtures`, which checks status gates, file hashes, path containment and PAN-shaped values. Never create a case with real client data or an invented CA result: QA-001A selection and QA-001C sign-off require the CA reviewer. The initial target is 25–30 cases under R9.

## Technology baseline

Next.js/React with Zustand, React Hook Form, Zod, TanStack Query where useful; NestJS with Express adapter (TypeScript); PostgreSQL with composite firm/client/case constraints and SQL-first migrations; Redis + BullMQ with a separate worker process; MinIO/S3-compatible object storage; AJV against exact official JSON Schema; `decimal.js` or equivalent; pnpm + Turborepo modular monolith.

## UI & Workspace Design

- `docs/design/03-single-canvas-luxury-redesign.md` is the controlling UI/UX design specification for `apps/web` (Single-Canvas Luxury Redesign: top command bar with Quick-Entry + client switcher + 1-click contextual drawers, slim conditional left anchor strip, one continuous inline-editable computation sheet, and live right consequence/governance rail).
- `docs/design/02-end-to-end-workspace-blueprint.md` and `docs/design/01-winman-gap-and-domain-audit.md` hold the full Winman-parity module inventory, gap analysis, and R1–R15 UX guardrails.
- `docs/design/prototype/` (`index.html`, `styles.css`, `data.js`, `core.js`, `modules.js`) is the clickable visual, CSS token, and interaction reference. When rewiring `apps/web`, keep all visual choices subordinate to R1–R15 (no fake rule-pack approvals, no unconfirmed OCR/AIS truth, no raw PAN leaks in multi-client views, no ERI auto-submission, and strict `@taxsuite/api-client` types from `api/openapi.yaml`).

## Workspace layout and commands

- `apps/web` (Next.js 16), `apps/api` (NestJS 12, ESM), `apps/worker` (BullMQ worker with one processor, `processors/document-extract.ts`; Redis itself is unavailable here).
- `packages/*` hold contracts and infrastructure. `packages/tax-engine` implements the deterministic engine — `compute.ts` plus `computation/` modules for salary, other sources, deductions, slabs, rebate, surcharge, cess, credits, interest, rounding and blockers, with `money.ts`, `trace.ts` and `routing.ts` supporting them. It also has `house-property.ts` and `presumptive.ts`, and the statutory AY 2026-27 release `ACT1961.AY2026-27.R1` lives in code at `ay2026-27-release.ts` (owner-unverified; per the direction reset, new logic cites its source, is tagged and registered, and is verified by the owner afterwards). `packages/itr-adapters` builds the ITR-1, ITR-2 and ITR-4 AY 2026-27 drafts and checks the portal's validation rules. `packages/tax-rules` holds the rule-metadata contract, rule files and release envelopes.
- `database/001_initial_schema.sql` (with later migrations `database/00N_*.sql`), `api/openapi.yaml`, `infra/docker-compose.yml` and `docs/backlog.csv` are working copies of the v2 starter artifacts. `api/openapi.yaml` is the source for the generated `@taxsuite/api-client` types (`pnpm generate:api`); do not hand-write response shapes in the web app.
- Verify changes with `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm format:check`, `pnpm validate:rules`, `pnpm validate:fixtures`, `pnpm validate:openapi`. Run `pnpm verify` for the full restricted-role path: it provisions the database, migrates as the migration role, bootstraps `taxsuite_app`/`taxsuite_worker`, enforces test-evidence floors and runs every gate with `CI=true`.
- Embedded PostgreSQL is available and is the verified database runtime: `pnpm db:dev:up`, `pnpm db:migrate`, `pnpm db:dev:bootstrap`, or `pnpm verify` (which does all three on `127.0.0.1:55432`). Docker, Redis, MinIO, a live ClamAV daemon and Keycloak are unavailable. Do not claim a Compose stack, BullMQ/Redis connection, S3 store, clamd connection or live OIDC realm was exercised unless it actually was.
- `knowledge-base/derived/` mirrors the Build Playbook and Research Library for review; the XLSX/DOCX originals remain authoritative.

## Tool scope

`.qoder/rules/tool-scope.md` binds installed tools to R11, R14 and R15: local browser UI testing and the embedded PostgreSQL harness are allowed; portal/ERI automation, cloud publishing and any non-local database mutation require explicit owner approval; document writers stay in derived or owner-named paths; client data never leaves the machine.

## Read order before any implementation task

1. `knowledge-base/README.md`
2. `knowledge-base/11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md`
3. `knowledge-base/13_Project_Baseline/BASELINE_AND_FILE_INDEX.md`; `knowledge-base/derived/SVMD_TaxSuite_Technical_Specification_v2.md` (full v1.1 conversion — the starter pack's `docs/TECHNICAL_SPECIFICATION.md` is v1.0 and superseded) and `.../engineering_starter_unpacked/SVMD_TaxSuite_Engineering_Starter_v2/docs/DECISION_LOG.md`; and the working contracts `api/openapi.yaml`, `database/001_initial_schema.sql`, `packages/`.
4. `knowledge-base/10_Source_Register/SOURCE_HIERARCHY.md`, `source_manifest.json`, `KNOWN_GAPS_AND_RESEARCH_BACKLOG.md`
5. `knowledge-base/01_Legislation/LEGISLATION_COVERAGE.md`, `knowledge-base/02_Rules/RULES_COVERAGE.md`
6. `knowledge-base/11_AI_Operating_Instructions/LEGAL_ROUTING_AND_RULE_RELEASES.md`, `DEFINITION_OF_DONE.md`, `GOLDEN_CASES_AND_QA.md`

## Required output per task

Before coding, report: (a) scope, (b) source documents/versions, (c) law framework and period, (d) schema version if relevant, (e) assumptions and unresolved questions. After coding, report: files changed, tests run, fixtures affected, limitations and CA review needed. Never claim runtime tests were run if only static inspection was done.
