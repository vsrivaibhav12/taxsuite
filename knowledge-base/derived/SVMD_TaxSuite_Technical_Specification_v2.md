# SVMD TaxSuite — Technical Specification (v1.1, derived)

> Derived from `knowledge-base/13_Project_Baseline/SVMD_TaxSuite_Technical_Specification_v2.docx` (SHA-256 `e9dd06f88d928474291b78e9853ed845e4a36b500320aa07f38571463a571b3c`). The DOCX is authoritative. The starter-pack `TECHNICAL_SPECIFICATION.md` is version 1.0 and is superseded by this conversion.

## Contents

- 1. Product objective
- 2. Product principles
- 3. Users and permissions
- 4. Reference architecture
- 5. Domain model
- 6. Database design
- 7. Tax domain and calculation engine
- 8. Source data, documents and reconciliation
- 9. Background processing
- 10. Frontend experience
- 11. API contract
- 12. Return generation and validation
- 13. Security, audit and operational controls
- 14. QA and release gates
- 15. Deployment and environments
- 16. Build sequence and work packages
- 17. Decisions closed and remaining items before implementation sprint 1
- Appendix A — Starter artifacts

## 1. Product objective

Build an internal Indian income-tax preparation and compliance platform for SVMD & Associates. The user experience should be a guided workflow: source data is captured once, extracted facts retain evidence, discrepancies become clear work items, calculations are reproducible, and the internal tax model is mapped to the correct official ITR schema through versioned adapters.

The first release is not intended to clone the UI or proprietary internals of Winman, Computax or other vendors. It should deliver a modern, reliable workflow that can be extended to a broader product later.

### 1.1 Initial return scope (proposed freeze)

- First supported period: AY 2026-27 under the Income-tax Act, 1961 (FY 2025-26).
- First adapters: ITR-1 and ITR-2, with exact form eligibility and official utility/schema release confirmed by the CA product owner before implementation.
- Next expansion: ITR-4, followed by ITR-3, with the PGBP engine and SVMD Tally Connector mappings.
- The 2025 Act / Tax Year return path remains architecturally supported, but no new-Act return adapter is production-ready until the relevant official form, schema and validator package is published and reviewed.

### 1.2 MVP outcomes

1. Create and manage clients and tax cases by taxpayer and tax period.

2. Upload, classify and process source documents asynchronously.

3. Capture extracted/proposed facts, trace every fact to evidence and require confirmation for important tax inputs.

4. Import supported data from AIS/TIS/26AS, Form 16, broker reports, bank statements and SVMD's Tally Connector.

5. Run reconciliations and expose only missing items, mismatches and exceptions.

6. Run deterministic tax computations against an approved, effective-dated rules release.

7. Generate return JSON using an approved, versioned form adapter.

8. Validate against the matching official JSON schema and server-side business validations.

9. Support maker-checker review, immutable approval and JSON export.

10. Record manual portal submission, e-verification and acknowledgement details.

### 1.3 Explicit non-goals for MVP

- Direct ERI submission or e-verification before current documentation, sandbox access, eligibility and production authorisation are confirmed.
- Browser scraping, portal password/OTP storage or user-session impersonation.
- All ITR forms and all statutory forms on day one; form coverage is released incrementally.
- Full notices, appeals, rectification, TDS and tax-audit workflows in the first release.
- AI-generated legal conclusions or unattended final approval/submission.

## 2. Product principles

- **Enter once, reuse everywhere:** a confirmed fact is reused across computations, ITR schedules, tax audit and future compliance modules.
- **Evidence first:** retain original file, extraction output, source location, confidence, reviewer corrections and confirmed value.
- **Explain every amount:** calculations must have a trace line, rule reference, formula/method, source facts and readable explanation.
- **Version everything material:** tax law/rules release, engine version, ITR schema release, adapter release and generated JSON hash.
- **Do not hide uncertainty:** missing or contradictory data becomes a blocker or a review task, never a silent zero.
- **Human approval at the right boundary:** document extraction may be automated; legal classification and final return approval remain controlled.

## 3. Users and permissions

| **Role** | **Core permissions** |
| --- | --- |
| Admin | Manage firm users, roles, settings, rule/schema release activation |
| Partner | Full case visibility, review/approval, filing oversight, release approval |
| Tax preparer | Create cases, upload documents, enter facts, reconcile and prepare computations/returns |
| Reviewer | Review facts, calculations and return packages; approve/reject with reason |
| Auditor | Read-only access to case evidence, calculation trace, approvals and audit events |
| Read-only | View assigned/authorised clients and case status only |

All API reads and writes must derive the firm scope from the authenticated membership. Never accept a browser-supplied firm_id as an authority. Reviewer approval should be performed by a different user from the preparer for cases where the firm requires maker-checker separation.

## 4. Reference architecture

### 4.1 Logical components

| **Component** | **Technology baseline** | **Responsibility** |
| --- | --- | --- |
| Web application | React + Next.js + TypeScript | Client workspace, guided wizard, review screens and status dashboard |
| Frontend state | Zustand + React Hook Form + Zod | Shared wizard state, screen form state and immediate input validation |
| API | Node.js + TypeScript modular monolith using NestJS (Express adapter) | Authentication, authorisation, workflow commands, domain queries and integrations |
| Database | PostgreSQL | System of record for clients, cases, facts, computation snapshots, filing records and audit |
| Queue | Redis + BullMQ | Dispatch and coordinate long-running jobs |
| Worker | Separate Node.js process | OCR, PDF parsing, spreadsheet imports, reconciliation and bulk exports |
| Object storage | S3-compatible interface; MinIO for local dev | Encrypted original documents, extraction artefacts, schema bundles and generated files |
| Tax engine | TypeScript package with decimal arithmetic | Pure deterministic tax calculations and explanation trace |
| Return adapters | Versioned TypeScript packages | Map the neutral tax model into a specific form/year JSON payload |
| Validation | Official JSON Schema + AJV + server-side business validators | Validate exact return payload against pinned schema/validator release |
| Integrations | Adapter interfaces | Tally Connector, source-file imports, ERI gateway when authorised |

### 4.2 Runtime flow

1. Browser calls the API and receives a resource/job identifier.

2. API checks firm membership, permissions, input contract and idempotency key.

3. API persists the command/job record in PostgreSQL and enqueues work in Redis/BullMQ.

4. Worker claims the job, reads source files, processes them and writes outputs and progress to PostgreSQL/object storage.

5. Browser polls or subscribes to the job resource; it never treats Redis state as durable evidence.

6. Confirmed tax inputs are assembled into an immutable calculation input snapshot.

7. Tax engine evaluates that snapshot with one approved rule release and emits an output plus trace.

8. A pinned return adapter maps the output and inputs into the selected return payload.

9. Validator checks schema and business rules. Reviewer approves the exact payload hash.

10. Approved JSON is downloaded for portal filing; filing metadata and acknowledgement are recorded.

### 4.3 Modular monolith boundaries

Use a pnpm + Turborepo monorepo, but keep domain modules isolated by dependency direction:

apps/ web/ # Next.js UI api/ # HTTP API, auth, permissions, orchestration worker/ # BullMQ processors; no browser codepackages/ domain/ # Entities, value objects, domain events, shared contracts application/ # Use cases / command handlers tax-engine/ # Pure deterministic computations tax-rules/ # Effective-dated rule bundles and release loader itr-adapters/ # Form + framework + tax-period mapping packages validation/ # JSON Schema and business validators document-ingestion/ # File type adapters, OCR/extraction interfaces integrations/ # Tally, AIS/26AS imports, broker and future ERI adapters database/ # SQL migrations, repositories and transaction helpers ui-kit/ # Reusable components and form patterns

Dependency rule: tax-engine must not import the database, HTTP clients, queue libraries, UI libraries or vendor integration packages. itr-adapters may consume domain and tax-engine output contracts, but tax-engine must not depend on ITR adapters.

## 5. Domain model

### 5.1 Main aggregates

- **Firm:** legal practice boundary, users and configuration.
- **Client:** assessee/entity master; taxpayer details are separately versioned/verified.
- **Tax Period:** framework, period type, period code and exact start/end dates.
- **Tax Case:** one client + tax period + filing/proceeding purpose. It carries workflow, assignees, selected form and regime.
- **Source Document:** immutable original upload with checksum, type and object-storage key.
- **Extraction Run / Extracted Fact:** versioned machine extraction output, confidence and source location.
- **Tax Fact:** proposed/confirmed/disputed fact used by the tax engine, with provenance.
- **Income / Transaction / Deduction / Credit / Loss / Election:** typed tax-domain inputs rather than raw ITR-shaped data.
- **Rule Release:** approved effective-dated legal/rate/threshold parameters with source manifest.
- **Form Schema Release:** official schema, utility version, change document, validation file and checksum.
- **Adapter Release:** code version mapping the domain model to that exact schema release.
- **Calculation Run:** immutable input and output snapshots, rule release, engine version and hashes.
- **Return Package:** payload snapshot/hash, schema/adapter pins, validation and approval state.
- **Filing Record:** manual or later authorised ERI submission/verification/processing details.
- **Background Job:** durable request, idempotency key, progress, attempt count, outcome and correlation ID.
- **Audit Event:** append-only record of material user/system actions.

### 5.2 Key relationships

- One firm has many users through memberships, clients, cases and tasks.
- One client has many cases across tax periods and filing purposes.
- One case has many source documents, facts, income items, transactions, deductions, credits, reconciliation runs and calculation runs.
- One calculation run pins one approved rule release.
- One return package pins one calculation run, one form schema release and one adapter release.
- One return package can have multiple validation runs, approval records and filing records, but an approved package payload is immutable.
- A client's verified loss balances and elections carry across years only through an explicit roll-forward/reconfirmation workflow.

### 5.3 Tax period / legal framework routing

Do not implement one global current_act flag. Each tax period is a first-class record with framework, period_kind, period_code, start and end dates, and the applicable label. Each tax case resolves its legal framework from the selected tax period. A rules release is selected by framework and applicable income period; it must be approved before a calculation can run.

The 1961 Act/1962 Rules and 2025 Act/2026 Rules are separate source/rule streams. Do not assume that a provision number or rule parameter can be copied between them. Any crosswalk is a research aid, not an executable legal equivalence unless approved by a tax reviewer.

## 6. Database design

The starter migration is in database/001_initial_schema.sql. It includes core tables for:
- Firms, users and firm memberships.
- Clients and taxpayer profiles.
- Tax periods and cases.
- Source documents, extraction runs, extracted facts and confirmed tax facts.
- Income items, capital transactions, deductions, tax credits, losses and elections.
- Accounting imports and reconciliation runs/items.
- Rule releases, rule parameters and legal sources.
- Official form schema releases and adapter releases.
- Calculation runs/trace lines and return packages/validation/approval/filing records.
- Background jobs, case tasks and append-only audit events.

### 6.1 Storage conventions

- UUID primary keys; all firm-owned rows carry firm_id directly or inherit it through a parent resource and must be scoped in repository queries.
- Dates are ISO calendar dates; timestamps are TIMESTAMPTZ in UTC.
- Money uses NUMERIC in PostgreSQL and decimal strings at the API/domain boundary. Use a decimal library such as decimal.js; never use IEEE-754 number for tax amounts.
- Flexible source-specific metadata is stored in JSONB, but fields required for joins, controls, reporting and tax computations remain typed columns.

Foreign-currency income items store gross/exempt/taxable headline amounts normalized to INR and retain original currency code, original gross amount, conversion rate to INR, rate date, source and legal conversion reference as typed fields. The approved effective-dated rule release determines the permitted conversion methodology; do not hard-code one rate source globally.
- Files live in object storage, not as large binary blobs in PostgreSQL. Store object key, MIME type, file size, SHA-256, uploader and timestamps in the database.
- Keep raw encrypted PAN/contact data separate from search fingerprints/masked display. Encryption keys are managed outside the database.
- Use optimistic concurrency (version/ETag) for edits to shared cases and facts.

### 6.2 Immutable records

A computation run records the complete input snapshot, rules release, engine version and output hash. A return package records the exact payload, schema release, adapter release and payload hash. Once approved/locked, it is not edited; a change creates a new calculation and package version, followed by a new review decision.

Audit events are append-only. Corrections are represented as new events and new record versions, not destructive edits to historical approvals or filing evidence.

## 7. Tax domain and calculation engine

### 7.1 Calculation contract

The engine exposes a pure interface:

computeTaxCase({ input, rules, engineVersion }): TaxComputationOutput

It must have no database access, network access, system clock dependency, random inputs or mutable global state. Date/time facts are explicit inputs. A repeat call with the same input snapshot, rules release and engine version must return the same normalized output and trace.

### 7.2 Proposed calculation pipeline

1. Validate completeness and status of all input facts.

2. Resolve taxpayer category, residential status and relevant period from confirmed facts.

3. Classify income items and transactions into domain schedules.

4. Calculate income by head using framework-/period-specific rules.

5. Apply exemptions, exclusions and permitted deductions.

6. Apply current-year and brought-forward loss rules.

7. Determine eligible tax regime/elections; do not silently assume a taxpayer election.

8. Calculate normal-rate and special-rate tax separately.

9. Calculate rebate, marginal relief, surcharge, cess and rounding under the approved rules.

10. Calculate interest and fee components using their own explicit inputs and due-date rules.

11. Match and apply tax credits with unmatched items surfaced for review.

12. Produce tax payable/refund, trace lines, warnings and blockers.

This pipeline is a domain outline, not an assertion that all legal computations are implemented. Each income head and each special case must be added with an approved technical note and test cases.

### 7.3 Rules registry

A rules release contains:
- framework and income-period applicability;
- release code, review/approval state and engine compatibility;
- effective-dated parameters (slabs, rates, limits, thresholds, CII, due dates, interest rules, eligibility conditions and form mapping references);
- source document, notification/circular/Finance Act citation, page/paragraph and checksum;
- reviewer and approval timestamp.

Do not store arbitrary JavaScript or SQL expressions as tax rules. Use typed, versioned parameter structures and reviewed calculation functions. If a legal change requires new computational behaviour, ship a reviewed engine code version alongside the rules release.

### 7.4 Amount precision and rounding

Use decimal arithmetic with explicit scale. Retain source amounts at their original precision where relevant, calculate intermediate figures without binary floating point, and apply legal rounding only at the stage required by the relevant rule/form. Every rounding step should have a trace entry and a test.

## 8. Source data, documents and reconciliation

### 8.1 Intake types

- Department-authorised AIS/TIS/26AS exports and taxpayer prefill JSON.
- Form 16 / Form 16A PDFs and structured files.
- Salary statements, interest certificates and rent/property statements.
- Broker/mutual-fund reports: CSV, XLSX and PDF adapters with transaction-level provenance.
- Bank statements: supported CSV/XLSX/PDF formats; classify credits as candidates, not automatic taxable receipts.
- TallyPrime through SVMD's local Tally Connector: TB, P&L, balance sheet, ledgers, vouchers, fixed assets, bank/cash and other supported reports.
- Prior-year ITR JSON, computation and acknowledgement.

Every adapter must declare its parser version, accepted format, extracted fields, limitations and test fixtures. Do not scrape portal pages or assume a public data API exists where none has been confirmed.

### 8.2 Extraction flow

1. Upload file; validate size, MIME and checksum.

2. Store original file immutably in object storage.

3. Create document row and enqueue extraction job.

4. Worker detects document family, runs parser/OCR, and emits typed candidate facts with confidence and page/cell/row source locator.

5. User reviews uncertain or material facts; accepted fact is written to the tax case.

6. Reconciliation compares source sets and creates matched/unmatched/mismatch/duplicate work items.

7. Reconciliation resolution records user, timestamp, reason and selected accepted fact.

### 8.3 Automation boundaries

Automate classification, table extraction, duplicate detection, suggested mapping, data comparison and draft clarification questions. Do not allow AI alone to approve residency, deduction eligibility, treaty relief, capital-gains edge cases, tax audit conclusions or final return submission. AI output must be labelled as a suggestion and retain underlying evidence.

## 9. Background processing

Use Redis + BullMQ initially, with one or more isolated worker processes. HTTP handlers should enqueue large work and return a job identifier, not perform OCR or large imports inline.

### 9.1 Initial queues

| **Queue** | **Job types** | **Retry guidance** |
| --- | --- | --- |
| document-ingestion | PDF parse, OCR, form extraction, image cleanup | Retry transient errors; do not retry unsupported/corrupt documents endlessly |
| spreadsheet-import | CSV/XLSX, broker, bank, Tally exports | Bounded retry; validation errors become actionable failed result |
| reconciliation | AIS vs books, 26AS vs TDS, broker duplicate checks | Idempotent by source versions and parameters |
| return-generation | Bulk return mapping, schema validation, report generation | Idempotent by calculation/schema/adapter hashes |
| notifications | Due-date and client-document reminders | Deduplicate by case/task/recipient/event |

### 9.2 Job reliability requirements

- Each job has a stable idempotency key and correlation ID.
- Persist job request, actor, case/document reference, status, attempt count, timestamps, progress, error and result in PostgreSQL.
- Redis is execution coordination only; it is not the audit/system-of-record store.
- Use exponential backoff with bounded attempts and per-job timeout/resource limits.
- Use explicit terminal FAILED / DEAD_LETTER status and a controlled replay action.
- A replay must not create duplicate facts, duplicate return packages or duplicate filing records.
- Workers must be restart-safe; write outputs atomically and mark success only after durable persistence.

## 10. Frontend experience

### 10.1 Guided workflow

1. Select client and tax period.

2. Answer high-level profile questions; determine likely form and document checklist.

3. Upload documents or connect supported data sources.

4. Review extracted details and unmatched items.

5. Resolve focused clarification questions.

6. Review income schedules and tax computation.

7. Compare eligible tax regimes and inspect explanations.

8. Review validation blockers and warnings.

9. Reviewer approves the generated return package.

10. Download JSON, complete portal filing manually and record acknowledgement/verification.

### 10.2 State and forms

- Zustand manages shared wizard navigation, current case context, unsaved section indicators and UI-level state.
- React Hook Form manages screen/section form state.
- Zod validates form inputs and API request DTOs on the client for fast feedback.
- TanStack Query may manage server state, caching and mutations; do not duplicate the entire server record in Zustand.
- Persist drafts to the API; browser memory/local storage is not the authoritative tax record.
- On every save, the API validates again and uses optimistic concurrency to prevent silent overwrites.

### 10.3 Elementary UX rules

- Progressive disclosure: show only sections relevant to confirmed answers.
- One question per unresolved issue where feasible.
- Explain why the system asks for a fact and show its source/evidence.
- Never silently turn missing information into zero or “No”.
- Distinguish not applicable, not known, not provided, zero and not reviewed.
- Present errors in plain language with the exact schedule/field, reason and correction path.
- Show a visible completeness meter, but do not imply legal correctness merely because all fields are filled.

## 11. API contract

The OpenAPI 3.1 contract is in api/openapi.yaml. Document upload uses a server-issued short-lived upload intent; the client never chooses an object-storage key. Route groups are:

The contract exposes dedicated list/create/read/update/delete resources for income items, capital transactions, deductions, tax credits, loss balances and elections. Reconciliation APIs expose the run summary, paginated result items and reviewer resolution commands. CalculationRun.output is typed as TaxComputationOutput, including its calculation trace and warnings.

| **Area** | **Representative routes** | **Use** |
| --- | --- | --- |
| Clients | GET/POST /clients, GET/PATCH /clients/{id} | Client master |
| Cases | GET/POST /tax-cases, GET/PATCH /tax-cases/{id} | Case workspace and workflow |
| Documents | POST /tax-cases/{id}/documents/upload-intents, POST /tax-cases/{id}/documents, POST /documents/{id}/process | Server-issued upload URL, finalise upload and process documents |
| Facts and typed inputs | GET/POST /facts; GET/POST/PATCH/DELETE /income-items, /capital-transactions, /deductions, /tax-credits, /losses and /elections | Maintain normalized schedules and confirmed facts |
| Reconciliation | POST /reconciliations; GET /reconciliations/{runId}; GET /items; PATCH /items/{itemId} | Queue, inspect and resolve source reconciliation |
| Computation | POST /tax-cases/{id}/calculations, GET .../calculations/{runId} | Compute and inspect trace |
| Returns | POST /tax-cases/{id}/return-packages, POST /return-packages/{id}/validate | Map and validate official JSON |
| Approval | POST /return-packages/{id}/approve | Bind sign-off to payload hash |
| Export | GET /return-packages/{id}/download | Download approved JSON |
| Filing | POST /return-packages/{id}/filing-records | Record manual portal activity |
| Jobs | GET /jobs/{jobId} | Poll job progress/outcome |

### 11.1 API conventions

- Prefix: /api/v1.
- JSON request/response; OpenAPI contract is the API source of truth.
- Bearer authentication; enforce firm membership and role permission on every route.
- Use Idempotency-Key for commands that enqueue work or create immutable packages.
- Use ETag/If-Match for patching mutable client/case/fact records.
- Use cursor-based pagination for list endpoints.
- Return structured application/problem+json errors with code, traceId and field-level errors.
- Never return raw PAN/contact details in list views; mask by default and reveal only to authorised users for justified workflows.
- Money values in JSON are decimal strings, not floating-point numbers.

## 12. Return generation and validation

### 12.1 Release bundle

For every supported return period/form, archive together:
- official utility/version reference;
- exact JSON schema file and dialect;
- schema-change document;
- validation PDF/document;
- published error-code catalogue if available;
- download URL/date/checksum;
- internal adapter version and regression test report.

A schema release is not active until a reviewer approves it and its adapter passes the golden test suite. Do not mix schema, validator and utility releases across versions without explicit compatibility testing.

### 12.2 Generation pipeline

1. Select approved calculation run.

2. Select approved form schema release matching framework, period and ITR form.

3. Select approved adapter release pinned to that schema and engine contract.

4. Map domain inputs/computation to form payload.

5. Validate JSON syntax and exact official JSON Schema.

6. Run server-side business/cross-schedule validations.

7. Compare output totals against computation snapshot.

8. Create immutable return package with SHA-256 and validation report.

9. Reviewer approves/rejects the exact payload hash.

10. Allow download only when approved and validation has no blocking errors.

### 12.3 Validation layers

- UI validation: Zod, immediate guidance only.
- API validation: authoritative DTO and state transition validation.
- Domain validation: confirmed facts, legal-period alignment, completeness and consistency.
- Calculation validation: arithmetic invariants and cross-head rules.
- Official schema validation: matching schema release.
- ITR business validation: published validations and internal reviewed rules.
- Review validation: human approval and hash match.
- Portal acceptance: separate external outcome, not inferred from local validation.

## 13. Security, audit and operational controls

Baseline requirements for handling taxpayer records:
- TLS in transit; encryption at rest for database backups and object storage.
- Encrypt PAN, contact data and other sensitive identifiers at the application boundary; manage keys separately from data.
- Use keyed fingerprints for search/deduplication; do not use plaintext PAN as a database index.
- Role-based access, firm scoping, MFA and short-lived sessions.
- Least-privilege service accounts; no public exposure of PostgreSQL, Redis or object-storage admin endpoints.
- Append-only audit events for material data changes, fact confirmation, rule activation, calculation, export, approval and filing records.
- Backup/restore testing and a documented recovery procedure.
- Document malware/file validation, size limits and type allow-lists before extraction.
- Separate development/test data from real client data; use anonymised fixtures for QA.
- Do not store Income Tax portal passwords, OTPs or DSC private keys.

## 14. QA and release gates

### 14.1 Golden library

Start Wave 0 with 25–30 anonymised AY 2025-26 / AY 2026-27 ITR-1, ITR-2, ITR-3 and ITR-4 fixtures, subject to approved internal use and CA review. Each fixture must include source notes, expected computation and, where available, the filed JSON/acknowledgement. Expand the stratified golden library to 200–500 cases over time, covering assessee type, form, income head, regime, residential status, special-rate income, losses, deductions, tax credits and unusual facts.

### 14.2 Required automated tests

- Unit tests for every tax calculation function and rounding boundary.
- Golden regression tests for each approved rule release and engine version.
- Property/invariant tests (e.g. no unexplained balancing differences; totals reconcile to component lines).
- Schema fixtures for valid, invalid and boundary JSON values.
- Adapter round-trip/field mapping tests with official sample files where available.
- Job idempotency, retry, worker restart, timeout and dead-letter tests.
- Multi-user concurrency and optimistic-lock tests.
- Permission/firm-isolation tests.
- UI workflow tests for draft recovery, conditional sections, validation and reviewer approval.
- End-to-end pilot tests using the official offline utility/portal process before actual client production use.

### 14.3 Release gates

A feature is not production-ready until:

1. Domain behaviour has a written CA-approved specification.

2. Tax rule sources and effective dates are recorded.

3. Unit + golden regression tests pass.

4. Official schema/validation bundle is pinned and tested where return output is involved.

5. Audit and reviewer actions are recorded.

6. Error messages and retry/recovery behaviour are tested.

7. A release owner signs off the deployment and rollback plan.

## 15. Deployment and environments

### Environments

- **Local:** Docker Compose for PostgreSQL, Redis and MinIO; seeded synthetic cases only.
- **Development/test:** isolated database/object store, CI migrations and anonymised fixtures.
- **Pilot:** restricted office deployment, named users, encrypted backup and controlled real-client cohort.
- **Production:** hardened deployment with monitored backups, worker health, access reviews, release approvals and incident runbook.

Keep web/API and worker deployments independently scalable. Start with one API instance and one worker process for pilot; scale workers horizontally when import/OCR volume requires it. Queue concurrency and file-size limits must be measured, not guessed.

## 16. Build sequence and work packages

| **Wave** | **Focus** | **Exit criterion** |
| --- | --- | --- |
| 0 | Foundation + schema corrections | Repo, CI, local services, NestJS/Express, auth, tenancy, schema fixes, audit conventions and 25–30 golden-case inventory. Developers can run the local stack and create firm/client/case records. |
| 1 | Client workflow + typed APIs | Client workspace, period registry, case lifecycle, wizard and typed tax-input CRUD APIs. Preparer can save/resume cases and manage typed inputs. |
| 2 | Documents + workers | BullMQ, object storage, extraction adapters and review. Documents upload, process, deduplicate, review and replay safely. |
| 3 | Imports + reconciliation | Prefill, Form 16, broker formats, Tally snapshots and reconciliation APIs. Selected sources are traceable; reviewers can resolve exceptions. |
| 4 | Rules + base tax engine | AY 2026-27 / 1961 Act rule release, decimal primitives, salary, house-property and other-sources foundation. CA-reviewed golden calculations pass. |
| 5 | Capital gains + ITR-1 / ITR-2 | Capital gains, deductions/losses/tax and ITR-1/ITR-2 adapters. Official schemas and internal business validations pass. |
| 6 | Review + manual filing | Maker-checker, immutable approval, JSON export, manual filing tracker and E2E tests. Approved JSON and filing history work end-to-end. |
| 7 | Pilot hardening + ERI discovery | Golden regression expansion, restore drill, monitoring and current ERI requirements enquiry. ERI remains disabled until authorised. |
| 8 | Business-return expansion | PGBP presumptive/normal books/depreciation/disallowances, Tally tax mappings, ITR-4 then ITR-3. CA fixtures and official schema validations pass. |

### Definition of done for each ticket

- Code merged with tests and reviewed.
- API/UI contract updated where applicable.
- Migrations are forward-only and tested against an empty and previous-version database.
- Logs carry request/job correlation IDs and exclude secrets/PII where not needed.
- Failure states are visible and recoverable.
- Documentation and feature flags are updated.
- No unreviewed tax-rule assumption is hidden in code.

## 17. Decisions closed and remaining items before implementation sprint 1

Decisions closed in this v1.1 baseline:
- API framework: NestJS with the Express adapter (ADR-014). Do not reopen this selection in Wave 0.
- Initial filing scope: AY 2026-27 under the 1961 Act, beginning with ITR-1 and ITR-2; ITR-4 follows, then ITR-3. The CA product owner approves exact eligibility and official schema releases.
- Golden fixtures: select 25–30 anonymised historical cases in Wave 0 and expand to 200–500 over time.

Remaining open decisions:
1. Deployment mode: office-hosted server/LAN vs managed cloud, considering backups, remote access and the local Tally Connector.
1. Authentication provider: support firm membership, MFA, session revocation and role assignment.
1. Client master deduplication: authoritative matching for PAN and non-PAN entities.
1. Source connector order: rank AIS/TIS/26AS, Form 16, broker reports, bank data and Tally by actual volume and availability.
1. Initial rules release: CA reviewers sign off exact legal period, source manifest and edge-case scope.
1. ERI path: request current Type-2/Type-3 eligibility, API specs, sandbox and financial requirements; not an MVP dependency.

## Appendix A — Starter artifacts

- PostgreSQL migration: database/001_initial_schema.sql
- API contract: api/openapi.yaml
- Shared TypeScript contracts: packages/domain/src/types.ts
- Tax engine/adapter interfaces: packages/tax-engine/src/interfaces.ts
- Architecture diagram: architecture/system.mmd
- Backlog: backlog/backlog.csv
- Local infrastructure: infra/docker-compose.yml
