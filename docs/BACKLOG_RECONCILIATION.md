# Backlog reconciliation — 15 November 2026, revised 21 November 2026

All 76 tickets in `docs/backlog.csv` were re-checked against the repository (76 data rows, counted
from the `Status` column). The CSV `Status` column now uses four values: **Done**, **In Progress**, **Blocked**, **Not Started**.

**Done** means every acceptance criterion passes, automated tests exist, runtime behaviour was verified, documentation is updated and any required approval exists. A module existing is not evidence. The Wave 2 cycle changed no tax provision, no expected fixture result and no unapproved legal conclusion: it added the rule-release envelope and a deterministic engine proven only against synthetic parameters. Runtime evidence is in `docs/WAVE2_RULE_RELEASES.md` and `docs/WAVE2_TAX_ENGINE.md`.

The 21 November remediation added migration `006_privilege_separation`, mandatory database tests, a single production extractor factory, isolated Decimal configuration and security hardening. It does not change any status count: the new work closes infrastructure criteria inside tickets that still have named acceptance gaps. See `docs/REMEDIATION_2026-11-21.md`.

The 22 November Wave 2 remediation added versioned rounding policies, confirmed-snapshot-only FINAL computation, statutory-instruction interest, the calculation-run API and persistence (migrations 007–008), the reviewer screen and engineering-only maker-checker decisions. No tax provision or expected fixture result changed and no statutory release exists. The same day added SEC-003 (P4 Increment 0: development OIDC provider, synthetic seed, auth orchestration and HTTP sign-in evidence); P4 Increment 1 then added the Playwright suite, curated screenshots and usability report, moving SEC-003 to Done. Status counts
are Done 7, In Progress 26, Not Started 36, Blocked 7.

| Status | Count | Meaning |
| --- | ---: | --- |
| Done | 7 | Acceptance criteria, tests, runtime and approvals all satisfied |
| In Progress | 26 | Substantive work exists; named criteria remain |
| Blocked | 7 | External decision, source or CA action required |
| Not Started | 36 | No substantive implementation |

The seven blocked tickets are `QA-001A`, `QA-001C`, `ERI-001` and `LEGAL-001`–`LEGAL-004`. The four
LEGAL tickets are the R2 `LEGAL_SOURCE_REQUIRED` queue: `LEGAL-001` (1961 Act ss. 288A/288B
rounding), `LEGAL-002` (2025 Act s. 516 rounding), `LEGAL-003` (1962 Rule 119A interest-base
rounding) and `LEGAL-004` (2026 Rules interest-base rounding). They block statutory rounding and
interest releases, not engineering-only computation.

## Ticket register

| Ticket | Wave | Title | Status | Evidence and remaining work |
| --- | ---: | --- | --- | --- |
| PLAT-001 | 0 | Create TypeScript monorepo | In Progress | Workspace builds, typechecks, tests, lints and formats locally; strict TS and package boundaries documented. CI workflow exists but has not executed (no repository/runner yet). |
| PLAT-002 | 0 | Create local infrastructure | In Progress | Compose file present; Docker unavailable. Embedded PostgreSQL 16.15 harness is the verified local runtime. Redis and MinIO remain unverified. |
| PLAT-003 | 0 | Create migration pipeline | In Progress | Migrations 001–008 applied to PostgreSQL 16.15 (41 tables, 32 with forced RLS); `schema_migrations` records all eight. Migration 006 separates runtime grants from the migration role and protects the ledger and append-only tables; 007 adds computation runs/approvals and 008 corrects the supersession trigger to `AFTER INSERT`. Migration runs are verified by `pnpm verify` and the CI workflow; rollback/recovery documentation is still outstanding. |
| PLAT-004 | 0 | Implement API error and correlation conventions | In Progress | Problem+JSON filter, stable error codes and correlation middleware implemented; contract tests cover health, correlation echo/replacement and 404 problem+json. OpenAPI lint is clean; the contract now publishes 81 operations, including the tax-period registry, assignment-filtered case paging, reconciliation run summaries, taxpayer profile read/replace, scan, replay, snapshot requirements, extracted-fact history and computation runs/decisions, all asserted for authentication. Job-to-request correlation not yet wired. |
| SEC-001 | 0 | Implement authentication and MFA | In Progress | Provider decided (Keycloak OIDC, ADR-021). OIDC code flow with PKCE, state/nonce, JWKS verification, MFA-claim enforcement, server sessions and CSRF are implemented and tested against a fake provider; login attempts are persisted in PostgreSQL with atomic single-use consumption. No live realm connected and it fails closed without configuration. Remaining: realm/client/redirect configuration, live-provider end-to-end run. |
| SEC-002 | 0 | Implement firm membership and RBAC | In Progress | Global session and permission guards, tenant context and RLS proven through HTTP against `taxsuite_app`: cross-firm `404`, permission denial, mandatory MFA, membership re-read and pooled-connection reuse. RBAC matrix owner approval and live-provider MFA remain. |
| SEC-003 | 1 | Enable browser-testable development authentication (P4) | Done | Increment 0: development-only OIDC provider (`scripts/lib/dev-idp.mjs`) with fail-closed production guard, redirect allowlist, PKCE S256, one-time codes, issuer/audience/nonce/expiry checks, picker `form-action` policy for the callback origin and ephemeral RS256 keys, covered by 9 `node --test` regression tests in `pnpm verify` and CI; loopback-only idempotent seed; `pnpm dev:auth` orchestration. Increment 1: CSRF-safe `apiFetch`, `/sign-in` page, Playwright runner (`pnpm test:e2e`, in `pnpm verify` and CI), 18 browser tests over synthetic data (one headed-only PDF capture), screenshots in `docs/evidence/p4/`, and `docs/P4_USABILITY_REPORT.md`. Sign-in for every role, MFA/RBAC/CSRF/superseded/self-approval denials and document/computation review are proven in a browser. The polish cycle then replaced the flat interest map with a structured `InterestSummary` contract (computed zero distinct from uncomputed, structured components rendered, historical snapshots labelled), gave MFA-pending sessions an explicit bar state while every other endpoint stays guarded, and traced the blank PDF pane to an `attachment` disposition that now serves PDFs `inline` (verified in headed Chrome). Role-level MFA is not claimed as ADR-029 step-up. |
| CASE-001 | 0 | Build client master APIs | In Progress | Client load/list/patch services, PostgreSQL repository, ETag concurrency, field protection and RLS-scoped queries implemented; routed in the API and covered by 10 workflow integration tests plus unit tests. UI and bulk import remain. |
| CASE-002 | 0 | Create tax period registry | In Progress | tax_periods table enforces framework/period-kind constraints and is covered by DB tests. A read-only registry now serves `GET /tax-periods` (framework and open-for-new-cases filters, framework/kind labels, contract-tested with 401/403/422 paths); the dev seed and integration fixtures populate both frameworks. Admin write/seed tooling remains. |
| CASE-003 | 0 | Build tax case lifecycle | In Progress | Case open/get/list/update services with assignment rules, no self-review, transition map, approved/filed immutability and ETag concurrency implemented and exercised against real PostgreSQL through the API. Case responses now carry preparer/reviewer assignments and the due date, and `GET /tax-cases` filters by the caller's own assignment slot (`assignedTo=me` with `assignedRole=preparer|reviewer|either`; arbitrary user ids are rejected by schema). Task assignment and notifications remain. The browser workbench reads these fields on the dashboard and in the read-only case workspace. |
| CASE-004 | 1 | Build task assignment and due dates | Not Started | Not started. case_tasks table exists only. |
| DOC-001 | 1 | Implement object storage adapter | Done | `ObjectStorage` port with sandboxed filesystem adapter verified at runtime (SHA-256 checked on put/get) and an S3 adapter covered by unit tests only. Server-controlled keys, MIME/size allow-list, single-use expiring upload token, firm/case scope and authenticated streaming download with hash re-verification are runtime-tested. Signed download URLs were deliberately not introduced; the directive allows authenticated streaming to satisfy the criterion. |
| JOB-001 | 1 | Implement BullMQ job framework | In Progress | Durable `background_jobs` rows, idempotency keys, retry/dead-letter state machine, heartbeat, lease and timeout enforcement, active-content dedupe and controlled replay (parent job, replay count, idempotent replay key) are implemented and runtime-tested with the inline queue. BullMQ adapter, exponential backoff and a separate worker remain unexercised because Redis is unavailable. |
| DOC-002 | 1 | Build document upload and registration | Done | Upload intents with hashed single-use tokens, raw upload, content-type sniffing, registration that re-verifies size/MIME/SHA-256, checksum dedupe, `DOCUMENT_REGISTERED` audit and queued extraction are exercised through HTTP. Uploads are scanned before use: CLEAN → UPLOADED, INFECTED → QUARANTINED with bytes deleted, scanner failure → SCAN_FAILED with a closed gate; download/register/process/replay refuse non-clean documents. Rescan is exposed. |
| DOC-003 | 2 | Build extraction adapter framework | Done | Versioned extractor registry with parser/version, real text-PDF Form 16 extractor, page + locator + confidence per field, `FAILED` and `PARTIAL` run persistence, per-job timeout propagation and fixture tests (18 package tests). A single production factory registers only the real PDF extractor; synthetic JSON extraction is test-only and refuses production construction. A `PARTIAL` result is produced at runtime through HTTP for a PDF missing the employer TAN and invents no value for it. |
| DOC-004 | 2 | Build extracted-fact review UI | In Progress | `/review/[documentId]` renders the original PDF page beside proposed fields with confidence, page and locator; accept/correct/reject posts a decision and reason; append-only history is fetched per field. Backend review, re-review and history are runtime-tested. The UI typechecks and builds but has not been exercised in a browser because no authenticated Keycloak session exists in this environment. |
| IMP-001 | 2 | Import taxpayer prefill JSON | Not Started | Not started. |
| IMP-002 | 2 | Build Form 16/16A parser | In Progress | One defined text-based Form 16 layout is parsed with pdfjs: Part A employer/employee/assessment year/TAN and Part B gross salary, exempt allowances, perquisites, taxable salary, total tax deducted and deductor. Every candidate carries page, label-line locator and confidence; missing sections yield `PARTIAL` with warnings and no inferred values; synthetic PDF regression tests pass and the PARTIAL path runs through HTTP. Scanned/OCR layouts and CA layout sign-off remain. |
| IMP-003A | 3 | Build first structured broker and mutual-fund adapters | Not Started | Not started. |
| IMP-003B | 3 | Expand broker formats and corporate-action normalization | Not Started | Not started. |
| IMP-004A | 3 | Integrate Tally Connector handshake and period-bound snapshots | Not Started | Not started. |
| IMP-004B | 3 | Import normalized Tally trial balance and financial statements | Not Started | Not started. |
| REC-001 | 3 | Build generic reconciliation framework | In Progress | Generic run and item persistence with tolerance matching, matched/mismatched outcomes, source references and per-item reviewer resolution with a mandatory reason, optimistic version check (412 on stale) and revision/audit history. Configurable tolerances remain. |
| REC-002 | 3 | Reconcile TDS credits | In Progress | `FORM16_TDS_VS_TAX_CREDITS` matched a confirmed TDS fact to a persisted tax credit at runtime; `FORM16_SALARY_VS_INCOME_ITEMS` also matched. PAN/TAN-aware matching and linkage of the reviewed outcome to a tax fact are absent. |
| RULE-001 | 4 | Build tax rule release registry | In Progress | Canonical rule-metadata schema (now including `IMPLEMENTED`), release envelope schema, authoring templates, archived-source hash checks, release locks with immutability, release comparison and tests exist (26 tax-rules tests). No statutory release can be authored until the 1961 Act/FA 2026/Rules bytes are archived. |
| RULE-002 | 4 | Create legal source and change workflow | In Progress | ITR-1 source matrix with URLs, dates, hashes and LEGAL_SOURCE_REQUIRED tickets. Release-level approval scopes and `compareReleases(requiresCaReview)` exist; a persisted change-request record and sign-off console do not. |
| TAX-001 | 4 | Implement decimal money primitives | In Progress | decimal.js money parsing, arithmetic, rounding and increment helpers implemented with 8 tests, including proof that `Decimal.clone()` isolates tax precision from global configuration; no JS Number for rupee values. API money boundary not yet exercised. |
| TAX-002 | 4 | Implement calculation input snapshot assembler | Done | Snapshot v2 (`taxsuite.confirmed-inputs.v2`) includes only `CONFIRMED` facts and persisted structured inputs in canonical order, a SHA-256 payload hash and an immutable row. Six completeness blockers (confirmed facts, income items, salary income, taxable-salary fact, regime election, TDS credit) and two warnings are evaluated before creation; blocked snapshots return 422 with the blocker list and an override token, and a stale token is rejected. Verified at runtime, including a reasoned incomplete-snapshot override. |
| TAX-003A | 4 | Implement salary income computation | In Progress | Salary computation implemented in `packages/tax-engine/src/computation/salary.ts`: gross, released standard deduction per regime, capped professional tax, negative-income blocker, multi-employer and exemption warnings, full trace. Unit-tested with synthetic parameters only; no CA salary specification, statutory release or golden fixture yet. |
| TAX-003B | 4 | Implement house-property and other-sources baseline | Not Started | Not started. Blocked by approved legal sources and CA house-property specification. |
| TAX-004A | 5 | Implement equity and mutual-fund capital gains engine | Not Started | Not started. Out of scope until the ITR-1 slice is accepted. |
| TAX-004B | 5 | Implement property and unlisted-asset capital gains engine | Not Started | Not started. Out of scope until the ITR-1 slice is accepted. |
| TAX-004C | 5 | Implement capital-gains adjustments and computation trace | Not Started | Not started. Out of scope until the ITR-1 slice is accepted. |
| TAX-005A | 5 | Implement deduction eligibility and limit engine | In Progress | Chapter VI-A engine implemented: per-regime allow-list, per-section cap, bank-interest base, approved-amount preference, disallowed/unsupported warnings and capped total. Synthetic tests only (6 cases); CA-approved limits and golden case remain. |
| TAX-005B | 5 | Implement exemption and deduction schedule mapping | Not Started | Not started. |
| TAX-006A | 5 | Implement current-year loss set-off rules | Not Started | Not started. |
| TAX-006B | 5 | Implement brought-forward loss ledger and expiry | Not Started | Not started. |
| TAX-007A | 5 | Implement regime eligibility and slab-rate comparison | In Progress | Slab validation (contiguity from zero, single open-ended band, rate bounds), slab tax, deterministic regime comparison and released tie-break implemented, with a warning when the case selection differs. Synthetic tests only; statutory AY 2026-27 rates, eligibility and CA sign-off remain blocked. |
| TAX-007B | 5 | Implement rebates, surcharge, cess and marginal relief | In Progress | Rebate (threshold, maximum, optional marginal relief), surcharge bands with marginal relief and cess implemented and traced, including explicit zero lines. Synthetic tests only; approved thresholds, rounding policy and expected results remain. |
| TAX-008A | 5 | Implement tax-credit matching and claim application | Not Started | Not started. |
| TAX-008B | 5 | Implement interest and final payable/refund bridge | In Progress | Assessment-style interest from released parameters and the credit-to-payable/refund bridge implemented (applied credit types, reconciliation warning, refund or non-refund excess). Synthetic tests only; statutory interest sources, due dates and golden case remain. |
| ITR-001 | 5 | Create schema release catalogue | In Progress | AY 2026-27 catalogue, FORM ITR-1, schema V1.1 and validation V1.0 archived with SHA-256; schema parses as draft-04. No DB release registry or approval state. |
| ITR-002A | 5 | Build AY 2026-27 ITR-1 adapter | Not Started | Not started. Adapter registry is empty; legal gates and schema/validation pairing must close first. |
| ITR-002B | 5 | Build AY 2026-27 ITR-2 adapter | Not Started | Not started. Explicitly deferred until ITR-1 passes acceptance. |
| ITR-003 | 5 | Implement official schema and business validation | In Progress | Draft-04 AJV harness implemented with independent business-rule separation, pin-by-hash enforcement, candidate-release gating and no-production-rules guarantee (14 tests). Pinned release registry and cross-schedule business rules pending CA-approved releases. |
| ITR-004 | 5 | Generate and export JSON package | Not Started | Not started. |
| WF-001A | 1 | Build guided tax-case wizard shell | In Progress | Increments 1–3: read-only tax-period registry, own-assignment case filtering and reconciliation summaries; work dashboard (own cases with preparer/reviewer filter, client names, open periods) and read-only case workspace (documents, facts, reconciliation summaries, calculation runs) with browser coverage in `e2e/07`; and the client-level taxpayer-profile API (`GET`/`PUT /clients/{clientId}/taxpayer-profile`, If-Match guarded, separate from case-level tax facts, with the existing income-item CRUD as the income-source surface). The six-step new-case wizard, taxpayer-profile and income-source entry screens, and missing-information refinements remain. |
| WF-001B | 1 | Implement server-saved draft and resume workflow | Not Started | Not started. |
| WF-002 | 2 | Build dynamic document checklist | Not Started | Not started. |
| WF-003 | 3 | Build targeted clarification queue | Not Started | Not started. |
| REV-001 | 6 | Build maker-checker return approval | In Progress | Computation-run decision API, persistence, service rules and reviewer screen exist: `POST /tax-cases/{caseId}/calculations/{runId}/approvals` binds the decision to run id, snapshot/release/output SHA-256, approver and note; REVIEWER/PARTNER only, MFA elevated, no self-approval, no duplicate active decision, superseded or failed runs refused. Decisions on engineering runs are labelled `ENGINEERING_ACKNOWLEDGEMENT`; a forced rerun invalidates the active decision inside the same transaction. Runtime-tested (11 computation integration tests) including cross-firm 404. Remaining before Done: the return-package decision (ITR payload hash) still depends on the adapter/validation slice, and the reviewer screen has not been exercised in a browser. |
| FILE-001 | 6 | Build manual filing tracker | Not Started | Not started. |
| QA-001A | 0 | Select and catalogue historical golden cases | Blocked | Blocked: 0 of 25 cases. Selection and internal-use permission are CA/owner actions; the five-slot first batch is specified in `docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`. |
| QA-001B | 0 | Anonymise golden cases and prepare fixtures | Not Started | Not started. Manifest validator, template, secure import CLI (PAN scan, allowlist, hashes) and the CA submission pack are ready; no case has been submitted. |
| QA-001C | 0 | CA-verify expected results for initial golden cases | Blocked | Blocked: requires anonymised fixtures and CA sign-off. No expected result has been invented; engine-derived expectations are prohibited. |
| QA-002 | 4 | Automate tax engine regression suite | Not Started | Not started. |
| QA-003 | 6 | Automate end-to-end return workflow tests | Not Started | Not started. |
| OPS-001 | 0 | Implement backup and restore procedure | Not Started | Not started. |
| OPS-002 | 6 | Implement monitoring and worker health | Not Started | Not started. Health endpoint and worker shell exist; queue metrics and alerts absent. |
| OPS-003 | 6 | Build rule/schema release activation console | Not Started | Not started. |
| ERI-001 | 7 | Obtain current ERI API and sandbox requirements | Blocked | Blocked: external specifications and authorisation not obtained. ERI remains disabled. |
| ERI-002A | 7 | Define ERI gateway contract and adapter boundary | Not Started | Not started. Integrations package records ERI as DISABLED. |
| ERI-002B | 7 | Implement ERI sandbox authentication and prefill adapter | Not Started | Not started. |
| ERI-002C | 7 | Implement ERI validation, submission and acknowledgement adapter | Not Started | Not started. |
| DB-001 | 0 | Patch baseline schema for FX, timestamps and document deduplication | Done | Done. Migration 001 carries FX provenance, `updated_at` triggers and the active-document partial dedupe index; migration 002 adds tenant RLS. Integration tests cover each criterion on PostgreSQL 16.15. |
| API-001 | 1 | Expose typed tax-input resource APIs | In Progress | Income items, deduction claims, tax credits and elections expose list/create/read/update/delete with decimal strings, ETag `If-Match` (412 on stale), append-only revisions and firm/case scope; runtime-tested. Capital transactions and losses remain contract-only, and the post-approval delete lock is not implemented. |
| REC-003 | 3 | Expose reconciliation result and reviewer-resolution APIs | Done | `GET` run detail, paginated item list, a run-summary list (newest first, no item detail, never recomputed) and `PATCH` item resolution are implemented and contract-tested. Resolution records code, mandatory note, reviewer and time, uses If-Match (412 on stale), writes a tax-input revision and audit event, and returns 404 across firms. |
| TAX-PGBP-001 | 8 | Implement presumptive taxation engine (44AD/44ADA/44AE) | Not Started | Not started. |
| TAX-PGBP-002 | 8 | Implement normal-books P&L and depreciation engine | Not Started | Not started. |
| TAX-PGBP-003 | 8 | Implement disallowances and Tally tax-adjustment mapping | Not Started | Not started. |
| ITR-005 | 8 | Build AY 2026-27 ITR-4 adapter | Not Started | Not started. |
| ITR-006 | 8 | Build AY 2026-27 ITR-3 adapter | Not Started | Not started. |

## Tickets advanced this cycle (Wave 2 remediation — 22 November 2026)

- `TAX-001`: versioned rounding policies with effective dates, per-target restrictions and a null policy; no statutory policy shipped.
- `TAX-008B`: interest now requires confirmed `ITR_DUE_DATE`/`ITR_FILING_DATE` facts and released instructions; missing data yields `MISSING_RULE`/`NOT_COMPUTED` instead of an implicit date.
- `REV-001`: computation-run decision API, persistence, service rules and reviewer screen; see its register row for remaining gaps.
- `PLAT-003`/`PLAT-004`: migrations 007–008 applied and the contract/client regenerated to 77 operations.
- `TAX-002`/`QA-002`: the confirmed snapshot is now the only input to a FINAL run, exercised end-to-end against PostgreSQL.

## Tickets advanced this cycle (Wave 1.5 — real document intelligence)

- `DOC-001`: reconciled the download criterion to authenticated streaming with tenant enforcement and SHA-256 verification; signed URLs are not introduced without a use case.
- `DOC-002`: content scanner port with fail-closed default, CLEAN/INFECTED/FAILED verdicts, quarantine of infected bytes, rescan endpoint, audit events and duplicate active-content protection.
- `DOC-003`: `PARTIAL` run persistence is now produced and tested; extraction jobs enforce per-job timeout with heartbeat/lease and expose controlled replay with parent linkage and idempotent keys.
- `IMP-002`: first real Form 16 PDF layout parsed with deterministic text extraction; synthetic PDF regression tests and HTTP-level PARTIAL evidence.
- `DOC-004`: reviewer workspace built (PDF page + proposals + confidence/locator + accept/correct/reject + history), backend review history exposed; browser run blocked by the absence of a live IdP session.
- `REC-001`, `REC-003`: per-item resolution with reason, If-Match concurrency, revision/audit history and cross-firm isolation.
- `TAX-002`: completeness blockers, stable override token and snapshot schema v2 verified at runtime.
- `DB-001`, `PLAT-003`, `PLAT-004`: migration 005 applied to PostgreSQL 16.15 with scan, job-control, history and resolution schema; OpenAPI/API client regenerated.
- `DB-001`: remains Done with runtime evidence.

## Tickets that remain externally blocked

- `QA-001A`, `QA-001C`: CA/owner must select, permit and verify the golden cases.
- `ERI-001`: official ERI specifications and written authorisation are outstanding; ERI is disabled.
- Legal-source tickets `LSR-ITR1-01`, `LSR-ITR1-04`, `LSR-ITR1-05`, `LSR-ITR1-06`, `LSR-ITR1-07`, `LSR-ITR1-08` remain open (Act 1961, Rules 1962 chain, circular register, schema-change document, release pairing). `LSR-ITR1-02` is source-obtained and awaits CA mapping; all tax-computation tickets remain gated on the open ones.
- Live Keycloak realm, MFA policy configuration and session values must be supplied as environment-specific secrets before production authentication can run.
