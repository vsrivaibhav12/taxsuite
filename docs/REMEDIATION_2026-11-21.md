# Engineering remediation and Wave 2 transition — record

**Date:** 2026-11-21. **Scope:** privileged database separation, mandatory database tests,
shared extractor factory, synthetic-extraction isolation, local version control, correctness and
security hardening, and documentation consolidation. **Not in scope:** tax rules, computation,
return adapters, CA approvals. No architecture redesign; no GitHub remote required.

Status after this work: see `docs/PROJECT_STATUS.md`.

## 1. Files changed

### P0-01 — Database privilege separation

| File | Change |
| --- | --- |
| `database/006_privilege_separation.sql` | New migration: narrows both runtime roles to `SELECT/INSERT/UPDATE`, sequence usage, no `CREATE`; revokes ledger writes; revokes `UPDATE/DELETE/TRUNCATE` on append-only tables; grants `DELETE` only on the five user-workflow tables; creates `login_attempts`; raises if a runtime role owns an application table. |
| `packages/database/src/role-guard.ts` | New `inspectRuntimeRole()` / `assertRestrictedDatabaseRole()`; rejects superuser, `BYPASSRLS` and table-owning roles. |
| `packages/database/src/index.ts` | Exports the role guard and test support. |
| `packages/database/src/migrate.ts` | Requires `DATABASE_MIGRATION_URL`; the runner never accepts a runtime URL. |
| `scripts/db-app-role.sql` | Rewritten for both roles; passwords come from session settings, not literals. |
| `scripts/db-bootstrap.mjs` | Requires `DATABASE_MIGRATION_URL`; passes role passwords via `set_config`; derives printed URLs from the admin URL. |
| `apps/api/src/persistence/persistence.module.ts` | Reads `DATABASE_APP_URL` only; no legacy fallback. |
| `apps/api/src/bootstrap.ts`, `apps/api/src/main.ts` | Startup rejects a non-restricted application role. |
| `packages/database/test/schema.integration.test.ts` | Added non-owner/BYPASSRLS assertions, grant matrix, ledger and append-only write denial, worker-role checks, `withTenant` rollback. |

### P0-02 — Mandatory database tests

| File | Change |
| --- | --- |
| `packages/database/src/test-support.ts` | `requireAppDatabaseUrl()`: hard error under `CI=true`, hard error by default, explicit visible skip only with `SKIP_DB_INTEGRATION_TESTS=true`. |
| `packages/database/test/schema.integration.test.ts`, `apps/api/test/auth.integration.test.ts`, `apps/api/test/workflow.integration.test.ts`, `apps/api/test/documents-workflow.integration.test.ts` | Use the shared helper; no `DATABASE_URL` fallback. |
| `scripts/verify.mjs`, `package.json` | `pnpm verify`: embedded PostgreSQL, migrate as admin, bootstrap roles, run every gate with `CI=true` and both runtime URLs. |
| `.github/workflows/ci.yml` | Optional GitHub pipeline mirrors the sequence on `postgres:16`. |
| `turbo.json` | Propagates `CI`, `SKIP_DB_INTEGRATION_TESTS`, all three database URLs, scanner and rate-limit variables to tasks. |

### P0-03 / P0-04 — Shared extractor factory and synthetic isolation

| File | Change |
| --- | --- |
| `packages/document-ingestion/src/factory.ts` | New `createProductionExtractionExecutor()` (real `form16.pdf` only), `createDocumentWorkflowTestExecutor()` and `createSyntheticForm16TestExecutor()`; the test factories refuse `NODE_ENV=production`. |
| `packages/document-ingestion/src/executor.ts` | Constructor-injected registry/selection; removed the default synthetic registry; exposes `descriptors()`. |
| `packages/document-ingestion/src/factory.spec.ts` | Parity between API and worker modes, rejection of synthetic and unsupported JSON at the production boundary, production-construction refusal. |
| `apps/worker/src/processors/document-extract.ts` | Uses the production factory and `DATABASE_WORKER_URL` (fallback only to `DATABASE_APP_URL`), with the role guard. |
| `apps/api/src/persistence/persistence.module.ts`, `apps/api/src/runtime.ts` | Default executor is the production factory; tests inject the test factory explicitly. |

### P0-05 — Local version control

`.gitignore` extended (`var/`, logs); repository initialised; baseline commit
`bcd3323` tagged `taxsuite-wave1.5-baseline`. No uploaded documents, database files, `.env` files
or golden cases are tracked.

### Phase 2 — Correctness and security hardening

| File | Change |
| --- | --- |
| `packages/tax-engine/src/money.ts`, `money.spec.ts` | `Decimal.clone()` for tax arithmetic; regression test proves global configuration is neither used nor mutated. |
| `apps/api/src/bootstrap.ts` | Helmet with CSP/no-sniff/no-referrer/same-site CORP; four route-scoped rate limiters mounted before the global prefix. |
| `apps/api/src/common/rate-limit.ts`, `rate-limit.spec.ts` | Fixed-window limiter, `RateLimit-*` headers, 429 `RATE_LIMITED` problem+json, test scaling and explicit disable. |
| `apps/api/src/auth/login-attempts.ts`, `auth.service.ts`, `auth.module.ts` | PostgreSQL-backed login attempts with hashed state and atomic single-use consumption. |
| `apps/api/src/persistence/content-scanner.ts`, `content-scanner.spec.ts` | Production requires ClamAV; signature/unconfigured rejected in production. |
| `packages/security/src/clamav-scanner.ts`, `clamav-scanner.spec.ts` | clamd INSTREAM adapter; CLEAN/INFECTED/error/unreachable behaviour tested. |
| `apps/api/test/contract.spec.ts` | Asserts Helmet headers and rate-limit advertisement. |
| `infra/.env.example` | Separate migration/API/worker URLs, scanner and ClamAV variables, rate-limit switch. |

### Phase 3 — Documentation

`docs/PROJECT_STATUS.md` created as the authoritative status; `README.md` reduced to an
introduction, setup and command guide; `docs/BACKLOG_RECONCILIATION.md` reconciled with migrations
`001`–`006`, persisted login attempts, 18 document-ingestion tests and 8 money tests. Historical
checkpoint reports and `STATUS_REPORT.md` were not rewritten.

## 2. Commands executed and results

```
DATABASE_MIGRATION_URL=… pnpm db:migrate
  Applying 006_privilege_separation
  Migrations complete: 1 applied, 6 discovered.

DATABASE_MIGRATION_URL=… node scripts/db-bootstrap.mjs
  Restricted roles taxsuite_app and taxsuite_worker are ready.

pnpm build            15/15 tasks passed
pnpm typecheck        24/24 tasks passed
pnpm lint             passed
pnpm format:check     passed
pnpm test (CI=true, restricted roles)
  11 packages, 37 files, 258 passed, 1 skipped
pnpm verify           "Verification passed: restricted-role migrations, gates and integration tests."
```

Per package: api 62, security 45, application 42, qa-fixtures 21 (+1 skipped), tax-engine 18,
document-ingestion 18, database 15, validation 14, tax-rules 13, storage 7, worker 3.

Grant evidence as `taxsuite_app`:

```
ledger_insert=false  audit_update=false  income_delete=true
income_truncate=false  facts_delete=true  login_attempts_delete=true
current_user=taxsuite_app
```

Role guard evidence:

```
admin: {"role":"taxsuite","isSuperuser":true,"bypassRls":true,"ownedApplicationTables":40}
admin rejected: refuses to start as superuser
app:   {"role":"taxsuite_app","isSuperuser":false,"bypassRls":false,"ownedApplicationTables":0}
app accepted
```

Test-policy evidence:

```
CI=true, no DATABASE_APP_URL → "[database schema] DATABASE_APP_URL is required when CI=true; … may not be skipped in CI."
no URL, no flag              → "[database schema] DATABASE_APP_URL is not set. …"
SKIP_DB_INTEGRATION_TESTS=true → 15 tests skipped with a visible warning
```

## 3. Backlog

Counts are unchanged by remediation: **Done 6, In Progress 21, Not Started 41, Blocked 3** of 71.
Remediation closes infrastructure criteria inside tickets that still have named gaps (for example
PLAT-003 still lacks rollback/recovery documentation). No tax ticket advanced.

## 4. Decisions

- Runtime roles get DML only; the migration role is the only schema administrator. Protected tables
  permit `INSERT` (their append-only triggers block mutation) but never `UPDATE`/`DELETE`.
- Test factories live in the shared package but refuse production construction; there is no runtime
  switch that can enable synthetic extraction.
- `DATABASE_URL` remains only for Compose/bootstrap compatibility; API and worker never read it.
- Development role passwords have documented defaults for the embedded harness; deployments must set
  `DATABASE_APP_PASSWORD` / `DATABASE_WORKER_PASSWORD`.
- Rate limiting is in-process and intentionally modest; distributed limiting is deferred until a
  deployment topology requires it.

## 5. Remaining risks and blockers

- No live ClamAV daemon, Redis/BullMQ broker, MinIO/S3 store, Docker stack or Keycloak realm was
  exercised. The ClamAV adapter, S3 adapter and BullMQ path are unit-tested or inline only.
- `login_attempts` is service-scoped but not tenant-scoped; it holds only hashed state.
- Rate limiting is per process; it will not coordinate across replicas.
- The GitHub Actions workflow has not run on a hosted runner; local verification is the evidence.
- No backup/restore drill, monitoring or alerting.
- No tax rules, CA-approved expected results, golden cases or activated ITR adapter. QA-001A/QA-001C
  and ERI-001 remain blocked on external decisions.

## 6. Next tasks (Wave 2)

1. CA submission and approval of the first five golden cases.
2. Complete the ITR-1 statutory source matrix.
3. Publish rule specifications for the first salary and interest scenarios.
4. Salary engine with traces and approved fixtures.
5. House-property and other-sources engines.
6. Deduction/exemption engine.
7. Regime comparison and tax computation.
8. Credits, interest and payable/refund bridge.
9. ITR-1 adapter bound to the pinned schema/validation release.
10. CA review and validated JSON export; adapter activation only after CA approval.
