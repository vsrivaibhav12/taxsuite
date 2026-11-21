# SVMD TaxSuite — Delivery Status and Gap Report

**As at:** 15 November 2026
**Prepared by:** AI engineering agent
**Baseline:** v2 artefacts (`knowledge-base/13_Project_Baseline/`)
**Purpose:** A complete, evidence-backed account of what has been built, ingested, verified and decided — followed by the open gaps, split between what engineering can close and what only the project owner / CA reviewer can close.

---

## 1. Status at a glance

| Dimension              | State                                                                                                             | Readiness                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Knowledge base         | 98 files; 74 provenance-locked and verified; four binary documents converted to Markdown                          | **Ready for review**              |
| Official legal sources | 18 of 51 items downloaded; 6 critical documents blocked by HTTP 403; 27 catalogue items left for manual retrieval | **Partial — blocks tax law work** |
| Engineering scaffold   | 14 workspace projects; build, typecheck, lint, format and 30 tests green                                          | **Ready**                         |
| Tax rules              | 0 rule files. Contract, validator and release lock exist                                                          | **Not started (correctly gated)** |
| Return adapters        | 0 adapters; registry deliberately empty; 0 pinned schema releases                                                 | **Not started**                   |
| Golden fixtures        | 0 of the 25–30 target cases                                                                                       | **Blocked on CA input**           |
| Backlog                | 71 tickets / 450 SP; all 71 marked "Not Started"                                                                  | **0% by ticket count**            |
| Database               | 34-table initial schema present; never executed against PostgreSQL                                                | **Unverified**                    |
| Security / case APIs   | Not started; auth provider and RBAC undecided                                                                     | **Blocked on owner decision**     |
| Filing                 | Manual/JSON-first only; ERI descriptor disabled                                                                   | **Correct by policy**             |

**Bottom line:** the documentation, contracts and scaffolding needed to start the build are in place and verified. Product code that computes or files tax has deliberately not been written, because the legal-source and CA-approval gates are not yet satisfied.

---

## 2. Detailed metrics

| Metric                                                            | Value                                                                                   |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Knowledge-base files on disk                                      | 98                                                                                      |
| Files hash-locked in `knowledge-base/LOCAL_FILE_CHECKSUMS.sha256` | 74 (74/74 verify)                                                                       |
| Derived Markdown documents                                        | 4, totalling 170,771 bytes                                                              |
| Official source-register items processed                          | 51 — 18 downloaded, 6 failed (403), 27 skipped for manual review                        |
| Starter-pack files verified                                       | 17/17 byte-identical to the zip                                                         |
| Backlog tickets / story points                                    | 71 / 450                                                                                |
| Backlog waves                                                     | 9 (Wave 0–8)                                                                            |
| Backlog epics                                                     | 18                                                                                      |
| Backlog priority split                                            | P0: 30 tickets/173 SP · P1: 35/238 · P2: 6/39                                           |
| Backlog status split                                              | Not Started: 71/71                                                                      |
| Workspace projects                                                | 14 (3 apps, 10 packages, root)                                                          |
| TypeScript/TSX source                                             | 33 files across `apps` and `packages` (including 2 generated schema types); 1,921 lines |
| Tests                                                             | 30 passing (14 fixture registry + 13 rule metadata + 3 problem details)                 |
| Build / typecheck tasks                                           | 12/12 build, 16/16 typecheck                                                            |
| Database tables in initial migration                              | 34 (not executed)                                                                       |
| OpenAPI operations paths                                          | 35 (not validated or code-generated)                                                    |
| Rule files                                                        | 0                                                                                       |
| Return adapters                                                   | 0                                                                                       |
| Pinned schema releases                                            | 0                                                                                       |
| Golden cases                                                      | 0 of 25 initial target                                                                  |
| Architecture decision records                                     | 20                                                                                      |

---

## 3. What has been done

### 3.1 Knowledge-base ingestion

- Imported the supplied `SVMD_TaxSuite_AI_Knowledge_Base.zip` with its 13-folder structure preserved under `knowledge-base/`.
- Added a per-file SHA-256 manifest (`knowledge-base/LOCAL_FILE_CHECKSUMS.sha256`). All 74 listed files verify with `sha256sum -c` (re-run 2026-11-15; 74 OK).
- Folder coverage: legislation (3 files), rules (3), Finance Acts (2), forms and schemas (26), new-Act forms (3), circulars (2), transition guidance (1), ERI/technical (2), calculators/reference tables (5), source register (6), AI operating instructions (10), competitor/workflow research (2), project baseline (24), derived (4), tools (2), plus root README, transfer prompt and manifest.
- Two supporting tools exist: `knowledge-base/tools/fetch_official_sources.py` and `requirements.txt`.

### 3.2 Binary-to-Markdown conversion

The four binary project documents were converted in full so they can be reviewed and searched; **the originals remain authoritative**.

| Source                                                 | Derived Markdown                                                     | Size     | Coverage                                                                                                                                                                                      |
| ------------------------------------------------------ | -------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SVMD_TaxSuite_Technical_Specification_v2.docx` (v1.1) | `knowledge-base/derived/SVMD_TaxSuite_Technical_Specification_v2.md` | 34,072 B | Full text, 52 headings, tables included                                                                                                                                                       |
| `SVMD_TaxSuite_Build_Playbook_v2.docx`                 | `knowledge-base/derived/SVMD_TaxSuite_Build_Playbook_v2.md`          | 32,165 B | Full text, 23 headings                                                                                                                                                                        |
| `SVMD_TaxSuite_Research_Library_v2.xlsx`               | `knowledge-base/derived/SVMD_TaxSuite_Research_Library_v2.md`        | 69,389 B | All 14 sheets (sources, ITR utilities, statutory forms, acts/rules, calculators, integrations, competitor benchmark, backlog, automation map, architecture, QA matrix, risks, update cadence) |
| `SVMD_TaxSuite_Engineering_Backlog_v2.xlsx`            | `knowledge-base/derived/SVMD_TaxSuite_Engineering_Backlog_v2.md`     | 35,145 B | All 4 sheets: Backlog, Roadmap, Definition of Done, Validation Changes                                                                                                                        |

### 3.3 Official source retrieval

`python knowledge-base/tools/fetch_official_sources.py` was executed on 2026-11-15. It does not bypass authentication, CAPTCHA, consent or portal restrictions.

| Outcome                         | Count | Detail                                                                                                                                                                                   |
| ------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Downloaded                      | 18    | ITR-1…ITR-7 AY 2026-27 JSON schemas (7), validation-rule PDFs (7), ITR-2/3/4 schema-change documents (3), Notification No. 45/2026 (1)                                                   |
| Failed — HTTP 403               | 6     | Consolidated Income-tax Act 1961 (as amended by FA 2026); consolidated Income-tax Act 2025; Notified Income-tax Rules 2026; Finance Act 2026; transition/interplay FAQ; new Rule 220 PDF |
| Skipped — catalogue/HTML/manual | 27    | Landing pages, download indexes, sources that require browser review                                                                                                                     |

Evidence: `knowledge-base/10_Source_Register/download_log.json` (run at `2026-11-15T06:57:54Z`).

Downloaded AY 2026-27 artefacts are reference material only. No adapter may run until an exact release is pinned, hashed and CA-approved (R10).

### 3.4 Engineering scaffold

**Applications**

| Project       | Implemented                                                                                                                                                 | Not implemented                                                    |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `apps/web`    | Next.js 16 / React 19 shell, one page, production build                                                                                                     | Every guided-workflow screen (WF-001A onward)                      |
| `apps/api`    | NestJS 12 (Express, ESM), `/api/v1`, health endpoint, correlation IDs, RFC 9457 `application/problem+json` filter with stable error codes and 5xx redaction | Auth, cases, clients, documents, jobs, computation, review, filing |
| `apps/worker` | BullMQ connection bootstrapped; fails fast without `REDIS_URL`; jobs without a processor fail visibly                                                       | All processors (OCR, extraction, imports, batch)                   |

**Packages**

| Package              | Present                                                                                                                       | Absent                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `domain`             | Money as decimal strings, legal framework/period types, case/fact/provenance/foreign-currency/income/reconciliation contracts | Repositories, services  |
| `tax-engine`         | Pure `ComputeTaxCase` signature, rule-bundle input, `TaxComputationOutput`, adapter/validator/persistence interfaces          | **All computation**     |
| `tax-rules`          | Canonical 17-field metadata JSON Schema, generated types, validator, release-lock file, 13 tests                              | **All rule data**       |
| `qa-fixtures`        | Fixture-manifest schema, validator, hash/path/PAN checks, coverage reporting, 14 tests                                        | **All cases**           |
| `itr-adapters`       | Approved-adapter registry, intentionally empty                                                                                | All adapters            |
| `validation`         | Schema-release pin type, intentionally empty pin list                                                                         | All pins and AJV wiring |
| `document-ingestion` | Extractor contract with source locators and confidence                                                                        | All extractors          |
| `integrations`       | Descriptor registry; ERI explicitly `DISABLED`                                                                                | All integrations        |
| `database`           | `pg` pool factory and SQL migration runner (checksums, advisory lock, per-file transaction, no edits to applied migrations)   | Repository layer        |
| `application`        | Problem-details builder and stable error codes, 3 tests                                                                       | Use cases               |

**Repository infrastructure:** pnpm 12.21.0 workspaces, Turborepo, strict TypeScript 5.9.3, ESLint, Prettier, Vitest, `.editorconfig`, and a GitHub Actions pipeline that runs format, lint, typecheck, rule validation, fixture validation, tests and build.

### 3.5 Contracts and controls added for the R1–R15 operating rules

The build was compared against the controlling 15-rule instruction, and the following hard controls were added:

- **Rule-metadata contract (R1, R2, R7, R8):** one canonical JSON Schema (`packages/tax-rules/src/rule-metadata.schema.json`) requiring rule ID, framework, period kind/code, effective dates, release ID, person categories, conditions, legal sources, calculation contract, form sources, tests, status and review. Generated TypeScript types; authorship template at `knowledge-base/11_AI_Operating_Instructions/RULE_METADATA_TEMPLATE.yml`; release lock at `packages/tax-rules/rules/release-lock.json`.
- **Validation gates:** `pnpm validate:rules` enforces schema validity, framework/period consistency, source hashes, CA reviewer fields, fixture references and hash-locked released rules. A metadata-valid rule is explicitly _not_ approved law.
- **Golden-fixture contract (R9):** `packages/qa-fixtures/src/fixture-manifest.schema.json` with status gates, file hashes, path containment and PAN-shaped-value scanning; `pnpm validate:fixtures` reports coverage against the 25-case target.
- **Determinism guardrails (R6):** `DecimalString` domain type and rule/interface contracts that require decimal arithmetic; no engine code exists that could introduce floating point.
- **Separation guardrails (R5):** adapter and validator interfaces are independent of the tax engine; the adapter registry cannot be populated without an approved adapter.
- **Filing restraint (R11, R14):** ERI integration is registered as `DISABLED`; no submission, e-verification or credential code exists.
- **Operating instructions:** `AGENTS.md` encodes R1–R15, the metadata and fixture contracts, the technology baseline and the required pre/post-task reporting.
- **CI:** every push runs the complete verification chain, so the gates cannot be skipped silently.

### 3.6 Attachment ingestion and document control

Three later attachments — `VALIDATION_REPORT_RESPONSE.md`, `SVMD_TaxSuite_Engineering_Backlog_v2.xlsx` and `SVMD_TaxSuite_Technical_Specification_v2.docx` — were proven byte-identical to the existing knowledge-base copies before acceptance.

The engineering starter pack (`SVMD_TaxSuite_Engineering_Starter_v2.zip`) was unpacked verbatim (17 files, all hash-matching the zip) at `knowledge-base/13_Project_Baseline/engineering_starter_unpacked/`. Working copies of the OpenAPI contract, SQL schema, Compose file and backlog were compared; differences are limited to Prettier formatting and the `@taxsuite/domain` import path.

**Document-control defects found and fixed:**

1. **Ambiguous baseline index** — the index listed "specification .docx / .md" without identifying which was authoritative. Replaced with an artefact table giving exact paths, hashes and authority.
2. **Read order pointed at a superseded document** — `AGENTS.md` directed agents to the starter pack's `docs/TECHNICAL_SPECIFICATION.md`, which is v1.0 and omits 85 substantive paragraphs from the v1.1 DOCX. Redirected to the derived v1.1 Markdown, with the v1.0 file explicitly labelled superseded.
3. **Starter-pack verification was unrecorded** — added the zip hash, 17/17 file match and working-copy comparison to `README.md` and the baseline index.

### 3.7 Backlog dependency reconciliation

The working copy `docs/backlog.csv` disagreed with the authoritative XLSX on four dependency cells: `TAX-PGBP-001`, `TAX-PGBP-002`, `ITR-005`, `ITR-006` each carried an extra `ITR-004` edge.

**Decision: adopt the XLSX.** Reasons:

- `ITR-004` is final packaging ("Generate and export JSON package"), wave 5, depending on `ITR-003;REV-001`; download is allowed only after validation and approval. It is downstream of validation, which is downstream of the adapters.
- Making pure PGBP computation engines depend on form serialization violates the domain/serialization separation (R5).
- The edge was applied inconsistently: sibling adapters `ITR-002A`/`ITR-002B` did not carry it.
- Neither candidate graph contains a cycle.

`docs/backlog.csv` was patched on exactly four rows; CRLF, UTF-8 without BOM and the trailing newline were preserved. Verification: 71/71 rows and all 11 columns byte-equal to the workbook, 0 diffs. The received CSV, XLSX, pack CSV and zip were **not** modified. The rationale is recorded in the derived backlog document and the baseline index, with a reversal path if the backlog owner intended a different meaning.

---

## 4. Verification evidence (2026-11-15)

| Check                    | Command                                                                   | Result                                                                                         | Limitation                                        |
| ------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Knowledge-base integrity | `sha256sum -c LOCAL_FILE_CHECKSUMS.sha256` (run inside `knowledge-base/`) | 74/74 OK                                                                                       | Manifest does not cover 24 later files (see G-D3) |
| Install                  | `pnpm install`                                                            | 14 projects, lockfile generated                                                                | —                                                 |
| Build                    | `pnpm build`                                                              | 12/12 tasks, including Next.js production build and NestJS ESM compile                         | Build artefacts only; no feature behaviour        |
| Typecheck                | `pnpm typecheck`                                                          | 16/16 tasks                                                                                    | —                                                 |
| Tests                    | `pnpm test`                                                               | 30/30 passing                                                                                  | Only infrastructure/contract tests                |
| Lint                     | `pnpm lint`                                                               | Clean                                                                                          | —                                                 |
| Formatting               | `pnpm format:check`                                                       | Clean                                                                                          | —                                                 |
| Rule validator           | `pnpm validate:rules`                                                     | Runs; no rule files present                                                                    | No production rule was validated                  |
| Fixture validator        | `pnpm validate:fixtures`                                                  | Runs; coverage 0/25                                                                            | No production fixture was validated               |
| API runtime (earlier)    | Manual requests                                                           | Health 200; correlation ID echoed; unknown route returns problem+json; `X-Powered-By` disabled | Health surface only                               |
| Web runtime (earlier)    | Production server                                                         | 200 with expected title                                                                        | One static page                                   |
| Worker runtime (earlier) | Start without `REDIS_URL`                                                 | Fails fast with a validation message                                                           | No processor executed                             |
| Migration discovery      | Runner dry discovery                                                      | Finds `001_initial_schema.sql`, computes SHA-256                                               | **Never executed against PostgreSQL**             |

**Explicitly not verified:** Docker Compose stack, PostgreSQL migration and constraints, Redis/BullMQ connection, object storage, OpenAPI 3.1 validation or client generation, and every tax computation, form-mapping, validation and filing behaviour.

---

## 5. Backlog position

All 71 tickets are marked "Not Started". The scaffold covers parts of Wave 0 (platform setup, API conventions, contracts) but no ticket has been formally closed.

| Wave | Tickets | SP  | Theme (indicative)                                                                                |
| ---- | ------- | --- | ------------------------------------------------------------------------------------------------- |
| 0    | 14      | 66  | Foundations: monorepo, infrastructure, API conventions, schema patch, security, golden-case setup |
| 1    | 7       | 44  | Client/case intake and document handling                                                          |
| 2    | 5       | 37  | Extraction, confirmation and reconciliation                                                       |
| 3    | 8       | 55  | Rules registry, tax-engine foundation, first computations                                         |
| 4    | 7       | 47  | Capital gains, deductions, credits, losses, elections                                             |
| 5    | 16      | 104 | ITR adapters, validation, packaging, review, filing, QA                                           |
| 6    | 5       | 34  | Imports (e.g. Tally) and PGBP expansion                                                           |
| 7    | 4       | 26  | Operations and scale                                                                              |
| 8    | 5       | 37  | Business-return expansion (ITR-3/4/5/6)                                                           |

Largest areas: Tax Engine (15 tickets/99 SP), ITR Adapter (7/47), Imports (6/39), Guided UX (4/29), Documents (4/26), ERI (4/26).

---

## 6. Open gaps

### 6.1 Legal-source gaps (blocking tax law)

| ID     | Gap                                                       | Impact                              | Status               |
| ------ | --------------------------------------------------------- | ----------------------------------- | -------------------- |
| KB-001 | Complete consolidated 1962 Rules and amendment chain      | AY 2026-27 rule implementation      | OPEN                 |
| KB-002 | Standalone enacted Finance Act 2025 text                  | Amendment provenance and transition | OPEN                 |
| KB-003 | Full notification/circular register for supported years   | Statutory change tracking           | OPEN                 |
| KB-004 | Tax Year 2026-27 (Act 2025) forms, schemas and validators | New-law filing engine               | OPEN                 |
| KB-005 | Current Type-2 ERI API, sandbox and authorisation         | Direct filing                       | OPEN (feature-gated) |
| KB-006 | Treaty texts/protocols/MLI for relevant countries         | DTAA and foreign income             | FEATURE-GATED        |
| KB-007 | FX conversion rates and official source policy            | Foreign income/assets               | OPEN                 |
| KB-008 | Historical law packs before AY 2026-27                    | Historical returns                  | NOT IN MVP           |
| KB-009 | Full circular/instruction/judicial catalogue              | Advanced interpretation             | ONGOING              |
| KB-010 | New-Act Forms 26/145/146 schemas and utilities            | Statutory form generation           | OPEN                 |

The six HTTP 403 documents are the concrete blocker: the consolidated 1961 Act, consolidated 2025 Act, notified 2026 Rules, Finance Act 2026, transition FAQ and Rule 220. Without the authenticated copies, no rule can cite a verified source hash.

### 6.2 Tax implementation gaps

- **No tax rules.** Zero rule files; deliberately gated on sources and CA-approved fixtures.
- **No computation.** `packages/tax-engine` contains interfaces only.
- **No adapters.** `APPROVED_RETURN_ADAPTERS` is empty; `PINNED_SCHEMA_RELEASES` is empty; no AJV validation of ITR payloads exists.
- **`decimal.js` is not installed.** The arithmetic convention is documented and typed, but no library enforces it yet.
- **No trace generation.** Output/trace types exist; nothing produces them.
- **No extraction.** The extractor contract exists; no OCR, PDF, CSV or XLSX extractor is implemented.
- **No jobs.** The worker has no processors.

### 6.3 Platform and security gaps

- No authentication, session management, MFA or firm-membership enforcement.
- No RBAC matrix or implementation (SEC-001/002).
- No client, case, fact, document or reconciliation APIs (CASE-001..003).
- Multi-tenant isolation exists only as SQL constraints; it has never been tested against a live database.
- Maker–checker approval (R13) and immutable audit events exist in the schema design, not in code.
- No object-storage integration.
- No OpenAPI validation or generated clients; 35 paths are untested.

### 6.4 Environment gaps

- Docker, PostgreSQL, Redis and MinIO are unavailable in this environment.
- The 34-table migration has never run; triggers, partial indexes, composite keys and `updated_at` behaviour are unproven.
- Queue connection, retry/dead-letter behaviour and worker processors are unproven.
- No disposable database for constraint and cross-firm isolation tests.

### 6.5 QA gaps

- 0 of the 25–30 initial golden cases exist (ADR-018). The registry rejects real client data and invented expected results by design.
- No CA-selected source cases, anonymisation review or signed expected outputs.
- No computation regression evidence is possible until the first rule release and its fixtures exist.

### 6.6 Residual document-control caveats

| ID   | Caveat                                                                                | Consequence                                                                                                              |
| ---- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| G-D1 | The starter pack still contains the superseded v1.0 `docs/TECHNICAL_SPECIFICATION.md` | Safe because it is labelled superseded in the index and `AGENTS.md`; do not build from it                                |
| G-D2 | The pack's `backlog/backlog.csv` still contains the four `ITR-004` edges              | Received artefact, retained unmodified; the working copy is authoritative for use                                        |
| G-D3 | `LOCAL_FILE_CHECKSUMS.sha256` covers 74 of 98 files                                   | The 18 downloaded sources, `download_log.json`, the 4 derived Markdown files and the manifest itself are not hash-locked |
| G-D4 | Derived Markdown is a conversion, not the legal or controlling text                   | Review against the originals is still pending (Y-2)                                                                      |
| G-D5 | 27 source-register items were skipped as catalogue/HTML                               | Each needs manual browser retrieval and archiving                                                                        |
| G-D6 | Downloaded ITR schemas are AY 2026-27 only                                            | No Tax Year 2026-27 (Act 2025) schema exists in the KB                                                                   |

---

## 7. Gaps at your end — actions only you / the CA reviewer can take

These are ordered by how much unblocked work depends on them. Each states what it releases.

### 7.1 Retrieval and legal inputs

| ID       | Action                                                                                                                                                 | Why it is yours                                                        | Unblocks                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Y-1**  | Retrieve the six 403-blocked documents from an authorised browser session; save them into `knowledge-base/` and record URL, retrieval date and SHA-256 | The portal blocks scripted access; authorised human access is required | Every AY 2026-27 and transition rule (KB-001/002/003, R1/R2) |
| **Y-9**  | Confirm the complete applicable 1962 Rules amendment chain and obtain the enacted Finance Act 2025 text                                                | Legal completeness judgement and official-source access                | Rule citations and effective-date metadata                   |
| **Y-8**  | Confirm whether Tax Year 2026-27 (Act 2025) forms/schemas are notified; provide them if so                                                             | Department publication status must be verified, not assumed            | New-law adapter planning (KB-004)                            |
| **Y-7**  | Approve the FX conversion method and official rate source for each foreign-income category                                                             | Requires legal interpretation and CA judgement                         | Foreign-income workflows (KB-007, ADR-020)                   |
| **Y-15** | Decide whether full official legal texts are stored in the repository or remain URL-indexed                                                            | Licensing, storage and review policy decision                          | Knowledge-base growth model                                  |

### 7.2 Approvals and scope

| ID       | Action                                                                                                                                                           | Why it is yours                                                         | Unblocks                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| **Y-3**  | Sign off AY 2026-27 ITR-1 and ITR-2 as the first adapters: eligibility, exact form/schema releases (e.g. ITR-1 V1.1, ITR-2 V1.2) and pinned validation documents | ADR-017 makes this a CA gate                                            | ITR-001/002, validation, packaging, filing (R10) |
| **Y-4**  | Select 25–30 historical cases, approve anonymisation, and supply CA-verified expected results                                                                    | The registry forbids invented results and real client data              | Every rule release (R9, QA-001A..C)              |
| **Y-12** | Nominate the CA reviewer(s) for rule releases and the maker/checker roles                                                                                        | Approval identity and separation of duties are organisational           | `review` fields, R7/R9/R13                       |
| **Y-13** | Ratify the backlog decision that the XLSX dependency values are correct (no `ITR-004` edges on the four tickets)                                                 | It is a backlog-owner decision, currently recorded as an agent decision | Clean dependency graph and wave planning         |
| **Y-14** | Confirm whether returns before AY 2026-27 are in product scope                                                                                                   | KB-008 is marked "NOT IN MVP"; only you can change scope                | Rule-pack and historical-case planning           |
| **Y-11** | Confirm the DPDP exclusion still stands (R15)                                                                                                                    | Owner direction                                                         | Security scope                                   |
| **Y-10** | Confirm ERI remains disabled, or start the written specification/sandbox/authorisation process                                                                   | Requires organisational authorisation                                   | Any future direct-filing work (R11)              |

### 7.3 Architecture and operations decisions

| ID       | Action                                                                                                                 | Why it is yours                                 | Unblocks                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------- |
| **Y-5**  | Choose the authentication provider and approve the RBAC matrix; confirm the deployment model (office server vs cloud)  | Affects identity, MFA, hosting and audit design | SEC-001/002 and every case/client API |
| **Y-6**  | Choose production object storage (MinIO, hosted S3-compatible, or office NAS with encrypted backup)                    | Operational and cost decision                   | DOC-001 onward and backup design      |
| **Y-16** | Decide the checksum-manifest policy: extend it to derived/downloaded files or keep it as "received package" provenance | Integrity semantics                             | G-D3 closure                          |

### 7.4 Reviews

| ID       | Action                                                                                                                                               | Why it is yours                                           | Unblocks                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------- |
| **Y-2**  | Review the four derived Markdown documents against the originals, starting with the Technical Specification and Backlog                              | Conversion fidelity affects every downstream decision     | Confidence in the documents agents build from |
| **Y-17** | Review the Validation Report Response's outstanding items (migration execution, OpenAPI validation, FX method, ITR scope, ERI) and confirm ownership | It is a pre-production checklist addressed to the project | The pre-production gate                       |

---

## 8. Recommended sequence

1. **You:** retrieve the six blocked documents and record hashes (Y-1). Nothing law-related should start before this.
2. **You:** ratify the ITR scope (Y-3) and the backlog reconciliation (Y-13); nominate CA reviewers (Y-12).
3. **Engineering (locally feasible now):** extend the checksum manifest (Y-16 decision permitting), validate the OpenAPI contract, install `decimal.js`, and prepare the DB-001 patch with constraint tests that can run once PostgreSQL is available.
4. **You + engineering:** settle auth and storage decisions (Y-5, Y-6). SEC-001/002 then unblocks case work.
5. **You/CA:** begin QA-001A case selection in parallel, because it is on the critical path for the first rule release.
6. **Engineering:** only after steps 1–5, implement the first vertical slice — one computation rule with fixtures, trace output, and a pinned adapter — rather than breadth-first feature work.

---

## 9. Artefact register

| Artefact                     | Path                                                                               | SHA-256 (prefix)    | Authority           |
| ---------------------------- | ---------------------------------------------------------------------------------- | ------------------- | ------------------- |
| Technical specification v1.1 | `knowledge-base/13_Project_Baseline/SVMD_TaxSuite_Technical_Specification_v2.docx` | `e9dd06f8…571b3c`   | Authoritative       |
| Engineering backlog v2       | `knowledge-base/13_Project_Baseline/SVMD_TaxSuite_Engineering_Backlog_v2.xlsx`     | `92e6dd0c…915a82e`  | Authoritative       |
| Backlog CSV (as received)    | `knowledge-base/13_Project_Baseline/SVMD_TaxSuite_Engineering_Backlog_v2.csv`      | `5f653669…4569dbae` | Received, immutable |
| Backlog CSV (working copy)   | `docs/backlog.csv`                                                                 | `e3354c96…303d4a`   | Reconciled to XLSX  |
| Engineering starter pack     | `knowledge-base/13_Project_Baseline/SVMD_TaxSuite_Engineering_Starter_v2.zip`      | `20b5ef69…ce5c5660` | Received, immutable |
| Baseline index               | `knowledge-base/13_Project_Baseline/BASELINE_AND_FILE_INDEX.md`                    | `b77f1288…45ef0a`   | Document control    |
| Workspace README             | `README.md`                                                                        | `2b640ac8…847e6482` | Operating guide     |

All 74 manifest-listed knowledge-base files currently verify. The five artefacts above are additionally covered by the manifest except the derived Markdown set noted in G-D3.

---

## 10. Honest limitations of this report

- No tax rule, adapter, computation, extraction, filing, authentication or case behaviour has been executed, because none exists.
- Docker, PostgreSQL, Redis, MinIO, OpenAPI validation and cross-tenant isolation were **not** exercised in this environment.
- Source availability was tested only through the unauthenticated fetch script; 403 responses reflect portal access control, not document nonexistence.
- Converted Markdown is a faithful-conversion claim, not a legal re-verification; the originals govern.
- The backlog reconciliation is an evidence-based engineering decision pending owner ratification (Y-13).
