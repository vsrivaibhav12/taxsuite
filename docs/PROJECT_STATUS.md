# SVMD TaxSuite — Project status

**Authoritative status document. Last verified: 2026-11-21.**
Where this document conflicts with an older report, this document wins for current state.
Historical checkpoint reports remain in `docs/` as dated evidence and are not rewritten.

## 1. Verified state

| Gate | Result (2026-11-21) |
| --- | --- |
| `pnpm build` | 15/15 tasks passed |
| `pnpm typecheck` | 24/24 tasks passed |
| `pnpm lint` | passed, no warnings |
| `pnpm format:check` | passed |
| `pnpm validate:rules` | passed (rule-metadata schema only; no tax rules released) |
| `pnpm validate:fixtures` | passed (0 approved golden cases) |
| `pnpm validate:openapi` | passed (75 operations) |
| `pnpm test` with restricted roles, `CI=true` | 11 packages, 37 test files, 258 passed, 1 skipped |
| `pnpm verify` | passed end-to-end: embedded PostgreSQL → migrations `001`–`006` as migration role → restricted role bootstrap → every gate and DB integration suite as `taxsuite_app` / `taxsuite_worker` |

Per-package tests: api 62, security 45, application 42, qa-fixtures 21 (+1 skipped), tax-engine 18,
document-ingestion 18, database 15, validation 14, tax-rules 13, storage 7, worker 3.

Database facts (live PostgreSQL 16.15, `127.0.0.1:55432`): 40 tables, 31 with forced row-level
security, migrations `001_initial_schema` … `006_privilege_separation` recorded in
`schema_migrations`.

### Database identity separation (P0-01)

- `DATABASE_MIGRATION_URL` is the only schema-admin credential. The API and worker read
  `DATABASE_APP_URL` and `DATABASE_WORKER_URL` respectively and never fall back to the migration or
  legacy `DATABASE_URL`.
- Startup guard (`packages/database/src/role-guard.ts`) rejects superusers, roles with `BYPASSRLS`
  and roles that own application tables. Runtime evidence:

  ```
  admin role:  {"role":"taxsuite","isSuperuser":true,"bypassRls":true,"ownedApplicationTables":40}
  admin rejected: TaxSuite evidence refuses to start as superuser "taxsuite": superusers bypass row-level security
  app role:    {"role":"taxsuite_app","isSuperuser":false,"bypassRls":false,"ownedApplicationTables":0}
  app accepted
  ```

- Migration `006_privilege_separation` plus `scripts/db-app-role.sql` enforce: `SELECT/INSERT/UPDATE`
  on application tables, sequence usage, no `CREATE`, no `TRUNCATE`, no `REFERENCES`/`TRIGGER`; no
  writes to `schema_migrations`; `UPDATE/DELETE/TRUNCATE` revoked on `audit_events`,
  `tax_input_revisions`, `input_snapshots`, `extracted_fact_history`; `DELETE` only on
  `income_items`, `deduction_claims`, `tax_credits`, `tax_elections`, `extracted_facts` and
  `login_attempts`.
- Integration tests assert these grants, append-only enforcement, tenant isolation, and the
  restricted identity of both runtime roles (`packages/database/test/schema.integration.test.ts`).

### Mandatory database tests (P0-02)

- `requireAppDatabaseUrl()` fails when `CI=true` and `DATABASE_APP_URL` is missing, fails by default
  without the variable, and skips only with an explicit `SKIP_DB_INTEGRATION_TESTS=true`, logging a
  visible warning. Demonstrated locally:
  - `CI=true`, no URL → `[database schema] DATABASE_APP_URL is required when CI=true; … may not be skipped in CI.`
  - No URL, no skip flag → error; skip flag → 15 tests skipped with a warning.
- `scripts/verify.mjs` provisions the database and runs all gates with `CI=true` and both runtime
  URLs. `.github/workflows/ci.yml` performs the same sequence on a `postgres:16` service (optional;
  not executed in this environment).

### Shared extractor registry (P0-03/P0-04)

- One production factory, `createProductionExtractionExecutor()` in
  `packages/document-ingestion/src/factory.ts`, registers only the real `form16.pdf` extractor and is
  used by both the API (no override) and the worker.
- Synthetic JSON extraction exists only behind `createDocumentWorkflowTestExecutor()` /
  `createSyntheticForm16TestExecutor()`, which refuse to construct when `NODE_ENV=production`.
  Production-boundary tests prove synthetic markers and unsupported JSON document types are rejected
  with a `FAILED`/`unresolved` outcome and no candidates, and that both execution modes produce
  identical descriptors and outcomes for supported PDFs.

### Security hardening (Phase 2)

- Decimal precision is isolated with `Decimal.clone()`; a regression test proves global
  `Decimal.set()` changes do not affect tax arithmetic and tax calls do not mutate globals.
- Helmet is applied (CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  same-site cross-origin resource policy). Contract tests assert the headers.
- Fixed-window rate limits cover `/api/v1/auth` (30/min), `/api/v1/document-uploads` (20/min),
  `/api/v1/documents` (120/min) and `/api/v1/jobs` (60/min), scaled ×100 under `NODE_ENV=test` and
  disableable with `RATE_LIMIT_DISABLED=true` for automated tests. Responses carry `RateLimit-*`
  headers and a 429 problem+json `RATE_LIMITED` body.
- OIDC login attempts are persisted in `login_attempts` (hashed state, expiry, atomic single-use
  `DELETE … RETURNING`), replacing the in-memory map.
- Production content scanning requires `SCANNER_DRIVER=clamav` with `CLAMAV_HOST`; the signature
  scanner and the unconfigured scanner are rejected when `NODE_ENV=production`. The ClamAV INSTREAM
  adapter is unit-tested against a fake clamd (CLEAN, INFECTED, error, unreachable → FAILED).

### Local version control (P0-05)

- Git repository initialised with a clean baseline commit and tag `taxsuite-wave1.5-baseline`.
- `.gitignore` excludes `node_modules/`, build output, `.turbo/`, `coverage/`, `.dev/`, `var/`,
  logs and all `.env*` files except `.env.example`. No uploaded client documents, embedded database
  files or golden cases are tracked (`packages/qa-fixtures/cases` contains only `.gitkeep`).

## 2. Capability status by area

Counts are purpose-specific; they are not interchangeable and not a measure of tax completeness.

### Infrastructure and platform

| Item | Status |
| --- | --- |
| Monorepo, strict TypeScript, lint/format, build, tests | Verified |
| PostgreSQL migrations and RLS | Verified (6 migrations, 40 tables, 31 forced-RLS) |
| Database privilege separation and role guards | Verified at runtime |
| API authentication (OIDC + sessions + CSRF + RBAC) | Implemented and tested with a fake provider; live Keycloak realm not exercised |
| Redis/BullMQ live queue and separate worker process | Inline queue verified; BullMQ adapter and Redis not executed |
| MinIO/S3 object storage | Filesystem adapter verified; S3 adapter unit-tested only |
| ClamAV engine | Adapter unit-tested; no live clamd |
| Rate limiting, security headers, login-attempt persistence | Verified |
| Backups, monitoring, alerts | Not implemented (OPS-001/OPS-002) |

### Document workflow

| Capability | Status |
| --- | --- |
| Upload intents, raw upload, registration, dedupe, SHA-256 re-verification | Runtime-tested |
| Scan/quarantine gate (fail closed) | Runtime-tested with signature scanner; ClamAV adapter unit-tested |
| Job lifecycle: retry, dead-letter, heartbeat, lease, timeout, replay | Runtime-tested on the inline queue |
| Real text-PDF Form 16 extraction with page/locator/confidence; PARTIAL path | Runtime-tested with generated synthetic PDFs |
| Extracted-fact review, corrections, append-only history | Runtime-tested; review UI builds but was not exercised in a browser |
| Reconciliation runs and item resolutions | Runtime-tested for Form 16 salary/TDS scenarios |
| Confirmed-input snapshot v2 with completeness blockers and override token | Runtime-tested |
| OCR/scanned-document extraction | Not implemented |
| Broker/MF, Tally and prefill importers | Not started |

### Tax engine

| Capability | Status |
| --- | --- |
| Decimal money primitives, rounding, trace, effective-date routing | Implemented with tests; no tax provisions |
| Input snapshot assembler | Verified |
| Salary, house property, other sources, deductions, regime comparison, credits, interest, PGBP, capital gains | Not started — no released rules or CA-approved expected results |

### Return adapters and QA

| Capability | Status |
| --- | --- |
| ITR-1 statutory source matrix and schema/validation pinning records | Catalogue only |
| ITR-1 AY 2026-27 adapter | Not started; adapter registry intentionally empty until schema release and CA approval |
| Any official-schema validation of a computed return | Not started |
| Approved golden cases | 0 of the 25–30 target; QA-001A/QA-001C blocked on CA reviewer |

### Backlog

`docs/backlog.csv` has 71 tickets: **Done 6, In Progress 21, Not Started 41, Blocked 3**.
The ticket-by-ticket evidence register is `docs/BACKLOG_RECONCILIATION.md`. "Done" requires
acceptance criteria, tests, runtime verification, documentation and any required approval — a module
existing is not evidence.

## 3. Known limitations and open external dependencies

- Docker, Redis, MinIO and a live ClamAV daemon are unavailable here; the embedded PostgreSQL harness
  is the verified database runtime. No Compose service, BullMQ broker, S3 store or clamd connection
  is claimed as executed.
- No live Keycloak realm, MFA enrollment or production OIDC run. Authentication is exercised against
  a fake provider.
- No OCR, no CA layout sign-off for Form 16 variants.
- No tax rule releases, no CA-approved expected results, no golden cases, no activated ITR adapter.
- Backups/restore drills and monitoring are not implemented.
- The baseline is committed locally only; no Git remote exists and the GitHub Actions workflow has
  not run on a hosted runner.

## 4. Wave 2 transition plan

1. CA submission and approval of the first five golden cases (QA-001A/QA-001B/QA-001C).
2. Complete the ITR-1 statutory source matrix (`03_Finance_Acts`, Rules, schema/validation pairs).
3. Rule specifications for the first salary and interest scenarios, with effective dates, citations,
   source hashes, release IDs and reviewer approval (RULE-001/RULE-002).
4. Salary computation engine with traces and approved fixtures (TAX-003A).
5. House-property and other-sources engines against approved cases (TAX-003B).
6. Deduction and exemption engine (TAX-005A/TAX-005B).
7. Regime comparison and tax computation, including rebate/surcharge/cess/marginal relief
   (TAX-007A/TAX-007B).
8. Tax credits, interest and final payable/refund bridge (TAX-008A/TAX-008B).
9. ITR-1 adapter bound to the pinned AY 2026-27 schema and validation release (ITR-002A), with
   official-schema verification (ITR-003).
10. CA review and a validated JSON export; adapter activation only after CA approval of the exact
    schema/validation release.

No tax computation rule may be written before its legal sources and expected results are approved.
Extracted facts remain proposals until a preparer confirms them.

## 5. Historical documents

| Document | Date | Purpose |
| --- | --- | --- |
| `STATUS_REPORT.md` (root) | 2026-11-15 | Earlier overall build report; superseded by this file for current status |
| `docs/WAVE0_WAVE1_CHECKPOINT_2026-11-21.md` | 2026-11-21 | Foundation checkpoint evidence |
| `docs/WAVE1_DOCUMENT_WORKFLOW_CHECKPOINT_2026-11-21.md` | 2026-11-21 | Document-workflow checkpoint evidence |
| `docs/WAVE1.5_DOCUMENT_INTELLIGENCE_CHECKPOINT_2026-11-21.md` | 2026-11-21 | Document-intelligence checkpoint evidence |
| `docs/REMEDIATION_2026-11-21.md` | 2026-11-21 | Remediation record: privilege separation, tests, extractor factory and hardening |
