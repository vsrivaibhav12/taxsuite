# Wave 1 document-to-confirmed-data checkpoint — 21 November 2026

Scope: sections A–G of the "SVMD TaxSuite — Wave 1 Execution Directive, Checkpoint:
21 November 2026". This report separates what was executed and observed at runtime
from interfaces, contract-only endpoints and test doubles. No tax provision, no return
adapter and no expected fixture result was produced.

## 1. What was delivered

| Directive section | State |
| --- | --- |
| A. Owner decisions | Eight decisions recorded as ADR-028 to ADR-033 plus the existing ADR-021 to ADR-027. No Keycloak configuration was added to source. |
| B. ITR-1 provenance | Corrected and re-verified: ITR-1 schema 30 June 2026, change document V1.1, validation 15 May 2026, utility v1.2.5 (16 October 2026). ITR-2's 13 August release is explicitly excluded. Release remains `activation_allowed: false`. |
| C. Document workflow | Filesystem storage adapter, durable metadata, upload intent → raw upload → registration → extraction → reviewer confirmation is implemented and exercised end to end against PostgreSQL. S3 and BullMQ adapters exist but were **not** run (no MinIO/Redis). |
| D. Structured tax inputs | Income items, deduction claims, tax credits and elections expose list/create/read/update/delete with ETag concurrency, append-only revisions and provenance. Capital transactions and losses remain contract-only. |
| E. ITR-1 slice preparation | Client → case → document → extraction → fact confirmation → reconciliation → frozen input snapshot runs end to end. No computation logic was added. |
| F. Legal and QA | Source matrix corrected; blocked sources remain blocked; 0 of 25 golden cases; no expected result invented. |
| G. Demonstration | Demonstrated against a synthetic Form 16 fixture as JSON, not a PDF, and not a CA-approved case. |

## 2. Tickets advanced

Statuses follow the strict rule in `docs/BACKLOG_RECONCILIATION.md`: no ticket is
Done unless every acceptance criterion has runtime evidence.

| Ticket | Status | Evidence in this cycle | Remaining acceptance criterion |
| --- | --- | --- | --- |
| DOC-001 | In Progress | `ObjectStorage` port, sandboxed `FilesystemStorageAdapter` (SHA-256 checked on put and get), `S3StorageAdapter` and 7 storage tests. Runtime upload/download went through the filesystem adapter. | Short-lived download URLs are not implemented; download is an authenticated streaming endpoint. |
| DOC-002 | In Progress | Upload intent with single-use hashed token and expiry; raw upload; registration re-verifies size, MIME and SHA-256; checksum dedupe; `DOCUMENT_REGISTERED` audit event; job returned. Runtime-tested. | Malware/content scanning hook is absent. |
| DOC-003 | In Progress | Extractor interface with parser/version, versioned registry, synthetic Form 16 executor, source locators, confidence, `FAILED` run state and audit. 8 tests. | `PARTIAL` is declared in types but never produced or tested; no real PDF parser. |
| JOB-001 | In Progress | Durable `background_jobs` rows, idempotency key, retry/max-attempt/dead-letter state machine, BullMQ queue adapter with exponential backoff, worker `document.extract` processor. Inline queue exercised at runtime. | Job timeout, controlled replay endpoint and a live Redis run are outstanding. |
| DOC-004 | Not Started | — | Review UI does not exist; only the API review action exists. |
| IMP-002 | Not Started | Synthetic JSON fixture only | No Form 16 PDF layout parser. |
| API-001 | In Progress | Income item, deduction, tax credit and election list/create/read/update/delete with decimal strings, ETag `If-Match` (412), revisions and RLS. Runtime-tested. | Capital transactions and losses are contract-only; delete lock after return-package approval is not applicable or implemented. |
| REC-001 | In Progress | Generic run + item persistence with tolerance matching and `MATCHED`/mismatch outcomes for two reconciliation types; runtime-tested. | Manual per-item resolution with reason is not implemented. |
| REC-002 | In Progress | `FORM16_TDS_VS_TAX_CREDITS` matched one credit to the Form 16 TDS fact at runtime. | PAN/TAN-aware matching and reviewed-outcome linkage to a tax fact are absent. |
| REC-003 | In Progress | `GET` run detail and paginated item list implemented; contract and integration tests. | `PATCH` item resolution is deliberately unmounted and returns `404`; the OpenAPI operation is marked `x-implementation-status: not-implemented`. |
| TAX-002 | In Progress | Snapshot assembler includes only `CONFIRMED` facts and persisted structured inputs, canonical JSON with SHA-256, immutable rows; snapshot v1 verified at runtime. | Completeness-blocker emission is not implemented. |
| PLAT-003 | In Progress | Migration `004` applied to the live database; ledger holds `001`–`004`; 38 tables, 30 with RLS enabled. | CI migration run and rollback/recovery documentation. |
| PLAT-004 | In Progress | Contract grew to 71 operations; deferred route explicitly unmounted; problem+json and correlation tests still pass. | Job-to-request correlation remains unwired. |
| QA-001A / QA-001C | Blocked | 0 of 25 cases | CA selection, permission and expected-result sign-off. |
| QA-001B | Not Started | Intake CLI and submission pack ready | No case imported. |

No ticket moved to Done this cycle. DOC-001, DOC-002, DOC-003, JOB-001, API-001,
REC-001, REC-002, REC-003 and TAX-002 each gained substantive runtime evidence but
retain the named acceptance criterion above.

## 3. Owner decisions recorded

Added to
`knowledge-base/13_Project_Baseline/engineering_starter_unpacked/SVMD_TaxSuite_Engineering_Starter_v2/docs/DECISION_LOG.md`
and reflected in `docs/RBAC.md`:

| ADR | Decision |
| --- | --- |
| ADR-028 | Sessions: 480 minutes absolute, 30 minutes idle; idle activity never extends the absolute lifetime. |
| ADR-029 | MFA: WebAuthn preferred, TOTP fallback, step-up assertion required for sensitive approvals. |
| ADR-030 | REVIEWER may confirm extracted facts with evidence; final approval excludes the preparer and anyone who substantively modified the final inputs. |
| ADR-031 | Redis + BullMQ and MinIO/S3-compatible storage are the target deployment services, behind `JobQueue` and `ObjectStorage` ports. |
| ADR-032 | ERI filing remains disabled; manual JSON export and human portal submission only. |
| ADR-033 | First product is the AY 2026-27 ITR-1 vertical slice under the Income-tax Act, 1961. |

The live-realm values, MFA method configuration and credentials remain
environment-specific secrets; no realm or secret was committed.

## 4. ITR-1 source provenance correction

Recorded in
`knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR1_RELEASE_PROVENANCE.json`
and `ITR-1_LEGAL_SOURCE_MATRIX.md`:

| Artefact | Release | SHA-256 | State |
| --- | --- | --- | --- |
| FORM ITR-1 (Notification 45/2026) | 30 March 2026 | `b7ca15d6…5911964` | Bytes pinned |
| ITR-1 JSON Schema V1.1 | 30 June 2026 (URL path `2026-06`) | `6a0ef9f6…48ce763` | Bytes pinned; embedded `SchemaVer`/`FormVer` still read `Ver1.0` |
| ITR-1 Schema Change Document V1.1 | 30 June 2026 | — | Not collected (`LSR-ITR1-07`) |
| ITR-1 Validation Rules V1.0 | 15 May 2026 | `fd0e447a…3a100a` | Bytes pinned; independently versioned |
| Common Offline Utility v1.2.5 | 16 October 2026 | — | Portal snapshot only; not a legal source |

The 13 August 2026 schema release is ITR-2 (`ITR-2_2026_Main_V1.2.json`) and is
explicitly excluded from the ITR-1 record. `activation_allowed` remains `false`:
the four artefacts do not share a release train, the change document is missing, the
schema file's embedded version text conflicts with its catalogue label, and no CA
reviewer has approved the pairing. No ITR-1 adapter was written.

## 5. Files created or modified

Document workflow and storage:

- `database/004_document_workflow_and_input_provenance.sql` (new): upload-intent
  hash/key columns, extraction job binding, `tax_input_revisions`, immutable
  `input_snapshots`, RLS forced on both new tables.
- `packages/storage/src/{filesystem-storage.ts,s3-storage.ts,filesystem-storage.spec.ts,s3-storage.spec.ts,index.ts}`
  (new package).
- `packages/application/src/{storage.ts,documents.ts,document-workflow.ts,extraction.ts,job-queue.ts}`
  (new/modified).
- `packages/document-ingestion/src/{executor.ts,form16-synthetic.ts,registry.ts,registry.spec.ts}`
  (new/modified).
- `packages/database/src/{pg-workflow-repository.ts,pg-tax-input-repository.ts}`
  (new/modified).
- `apps/api/src/documents/{documents.controller.ts,documents.module.ts}` (new).
- `apps/api/src/persistence/{persistence.module.ts,bullmq-job-queue.ts}` (new/modified).
- `apps/worker/src/{main.ts,processors/document-extract.ts,processors/index.ts}`
  (new/modified).

Structured tax inputs:

- `packages/application/src/tax-inputs.ts` (new).
- `apps/api/src/tax-inputs/{tax-inputs.controller.ts,tax-facts.controller.ts,tax-inputs.module.ts}`
  (new).

Contract and client:

- `api/openapi.yaml`: 71 operations; new document, extraction, fact-review and
  snapshot operations; deferred reconciliation item resolution marked not implemented.
- `packages/api-client/src/schema.d.ts` (regenerated).
- `apps/api/test/contract.spec.ts` (26 document/input routes asserted `401`; deferred
  route asserted `404`).

Tests:

- `apps/api/test/documents-workflow.integration.test.ts` (new, 11 tests).
- `apps/worker/src/processors/sample.spec.ts` (updated for `document.extract`).

Configuration and decisions:

- `turbo.json`: `DATABASE_APP_URL`, storage and queue variables declared as global
  env so strict mode does not filter them.
- `apps/api/package.json`: `express` declared (raw-body middleware).
- `docs/RBAC.md`: ADR-028 to ADR-030, fact-confirmation policy, endpoint table.
- `knowledge-base/.../DECISION_LOG.md`: ADR-028 to ADR-033.
- `knowledge-base/04_Forms_and_Schemas/AY_2026_27/{ITR1_RELEASE_PROVENANCE.json,ITR-1_LEGAL_SOURCE_MATRIX.md}`.

## 6. Commands executed and results

```text
pnpm build                                    -> 15/15 tasks
pnpm typecheck                                -> 24/24 tasks
pnpm lint                                     -> pass
pnpm format:check                             -> pass
pnpm validate:openapi                         -> valid (4 justified ignores)
pnpm generate:api                             -> schema.d.ts regenerated
DATABASE_APP_URL=<taxsuite_app> turbo run test --force -> 19/19 tasks, 209 tests passed, 1 skipped
```

Per suite: API 36, database 12, application 42, security 36, validation 14,
document-ingestion 8, storage 7, tax-engine 17, tax-rules 13, qa-fixtures 21
passed + 1 skipped, worker 3.

## 7. Live database evidence

Embedded PostgreSQL 16.15 on `127.0.0.1:55432`, queried directly after the run:

- `schema_migrations`: `001_initial_schema`, `002_row_level_security`,
  `003_sessions_and_oidc`, `004_document_workflow_and_input_provenance`.
- 38 base tables in `public`; 30 have row-level security enabled.
- `tax_input_revisions` and `input_snapshots` both have `FORCE ROW LEVEL SECURITY`.

## 8. Runtime demonstration (11-test slice)

`apps/api/test/documents-workflow.integration.test.ts` runs the HTTP API against
real PostgreSQL as the non-superuser `taxsuite_app`, with synthetic identities and
a synthetic Form 16 JSON fixture. Observed assertions:

1. Preparer creates a client (`201`) and a tax case (`201`, framework `ACT_1961`).
2. Reviewer upload-intent attempt returns `403` (no `document:write`).
3. Preparer receives an upload intent (`201`) with a server-controlled upload URL
   and token.
4. Raw bytes PUT returns `200` with the expected SHA-256 and size.
5. Registration returns `202`; the inline job is `SUCCEEDED`; the document is
   `REVIEW_REQUIRED`; `GET /facts` is empty — extraction did not create confirmed tax facts.
6. Extraction returns one run with at least 10 `PENDING` proposals carrying source
   locators and confidence (TDS `125000.00`).
7. Reviewer `ACCEPT` and `CORRECT` create two `CONFIRMED` facts
   (`SALARY_TAXABLE`, `TDS_DEDUCTED`) with source references; `REJECT` leaves no
   tax fact and marks the proposal `REJECTED`.
8. Content download returns the original bytes with `ETag` and `X-Content-SHA256`
   equal to the stored hash.
9. Preparer records an income item (ETag `"1"`), a TDS credit and a regime
   election; both reconciliations report `MATCHED`; a snapshot v1 with
   `taxsuite.confirmed-inputs.v1` payload is frozen and read back (2 facts, 1 income
   item, 1 credit, 1 election).
10. Deduction update/delete enforce `If-Match`: missing header `422`, stale token
    `412`, valid update `200` (ETag `"2"`), stale delete `412`, valid delete `204`;
    `tax_input_revisions` holds `CREATE`, `UPDATE`, `DELETE` by the preparer.
11. A different firm receives `404` for the document.

## 9. Runtime versus contract-only

Runtime-verified against PostgreSQL:

- OIDC login/session/CSRF/RBAC (fake provider), client and case APIs, document
  upload/registration/retrieval, extraction proposals, fact confirmation,
  structured income/deduction/credit/election APIs, two reconciliation types,
  input snapshots, audit events, revisions and tenant isolation.

Interfaces or adapters tested only in isolation:

- `S3StorageAdapter` (unit tests only; MinIO unavailable).
- `BullMqJobQueue` and the Redis worker (compiled and unit-tested; no Redis).
- Keycloak itself (fake OIDC provider; no live realm).
- Synthetic Form 16 extractor (JSON fixture, not PDF).

Contract-only and not mounted:

- Capital transactions (`/capital-transactions`) and losses (`/losses`).
- Reconciliation item resolution (`PATCH .../items/{itemId}` returns `404`).
- Calculations, return packages, approval, download, validation and filing records.
- Extracted-fact review UI, task assignment, guided workflow and ERI.

## 10. Legal sources and golden cases

- Blocked sources are unchanged: consolidated Income-tax Act 1961 and the principal
  1962 Rules chain still return HTTP 403 from this network; no bypass was attempted.
  `LSR-ITR1-01`, `-04`, `-05`, `-06`, `-07`, `-08` remain open.
- Golden cases remain **0 of 25**. The five-case first batch, anonymisation rules,
  attestation and intake commands are specified in `docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`.
  No case, input or expected result was fabricated.
- No calculation rule, tax rate, threshold or expected output was authored.

## 11. Decisions still required from the owner or CA

1. CA selection, internal-use permission and anonymisation for the first five cases,
   plus the reviewer who signs expected results (QA-001A/QA-001C).
2. Confirmation or replacement of the ITR-1 schema V1.1 / validation V1.0 pairing,
   and retrieval of the V1.1 schema-change document (LSR-ITR1-07/08).
3. A live Keycloak realm: realm name, client IDs, redirect URIs, cookie domain and
   the WebAuthn/TOTP policy configuration (stored as environment secrets).
4. An authorised path to the blocked CBDT documents (Act 1961, Rules 1962 chain,
   Finance Act 2026).
5. Whether authenticated download is acceptable in place of short-lived signed URLs
   for DOC-001 before the office deployment.

## 12. Blockers

- No CA-approved source pair, golden cases or expected results.
- No live Keycloak realm or MFA provider.
- Redis, MinIO and Docker unavailable; BullMQ and S3 adapters are unexercised at runtime.
- No malware/content-scanning service available for the DOC-002 hook.
- Blocked CBDT/India Code retrieval from this network.

## 13. Recommended next tasks

1. Add the malware/content-scan hook to registration and implement signed,
   short-lived download URLs to close DOC-001 and DOC-002.
2. Emit extraction `PARTIAL` states with a fixture, and complete per-item
   reconciliation resolution to close DOC-003, REC-001 and REC-003.
3. Add job timeout and controlled replay, then run the BullMQ adapter against Redis.
4. Emit snapshot completeness blockers and lock structured inputs once a return
   package is approved (TAX-002, API-001).
5. Implement the extracted-fact review UI (DOC-004) on top of the existing review API.
6. Intake the first five anonymised CA-approved cases and record expected results.
7. Close the legal-source tickets through the owner's authorised retrieval path
   before any ITR-1 adapter or tax computation is started.
