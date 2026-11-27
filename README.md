# SVMD TaxSuite

Indian income-tax preparation and filing platform for internal CA-firm use (multi-firm
eventually). It is built source-first: every rule cites its statutory source. Since the
[2026-11-27 direction reset](docs/DIRECTION_2026-11-27_BUILD_THEN_OWNER_VERIFY.md), modules are
built end to end and the owner verifies them afterwards in the
[Verification Register](docs/VERIFICATION_REGISTER.md).

**Try it:** [`docs/RUNBOOK_CLIENT_TO_FINALIZATION.md`](docs/RUNBOOK_CLIENT_TO_FINALIZATION.md) walks one synthetic case from client creation to reviewer sign-off (`pnpm dev:auth`, then `pnpm demo:journey`).

**Current status:** the engineering platform, database privilege separation and
document-to-confirmed-data workflow are implemented and verified. AY 2026-27 rule release
`ACT1961.AY2026-27.R1` (salary, other sources, house property, presumptive income, Chapter VI-A,
slabs, rebate, surcharge, cess, ss.234A–234C) and ITR-1, ITR-2 and ITR-4 JSON export exist, but
**no module is owner-verified yet, so no output is a verified tax result.** Golden fixtures are
engineering-derived (`owner_verified: false`). Open assumptions are in
[`docs/ASSUMPTION_REGISTER.md`](docs/ASSUMPTION_REGISTER.md); older status and evidence are in
[`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md).

## Requirements

- Node.js ≥ 22.12 (enforced: `pnpm install` and every script refuse older versions; last full verification on 26.13.0, see `docs/PROJECT_STATUS.md`)
- pnpm 12.21.0 (`corepack enable pnpm`)
- PostgreSQL 16. Either the embedded harness (`pnpm db:dev:*`, used in this environment) or the
  Compose stack in `infra/`.
- Redis and MinIO for the real worker and S3 storage. Neither has been exercised here.

## Quick start (embedded PostgreSQL)

```bash
pnpm install
pnpm db:dev:up                     # starts embedded PostgreSQL on 127.0.0.1:55432

export DATABASE_MIGRATION_URL='postgresql://taxsuite:taxsuite_dev_password@127.0.0.1:55432/taxsuite'
pnpm db:migrate                    # applies database/001..014
pnpm db:dev:bootstrap              # creates taxsuite_app / taxsuite_worker, prints both URLs
export DATABASE_APP_URL='postgresql://taxsuite_app:...@127.0.0.1:55432/taxsuite'
export DATABASE_WORKER_URL='postgresql://taxsuite_worker:...@127.0.0.1:55432/taxsuite'
```

Role passwords default to development values; set `DATABASE_APP_PASSWORD` and
`DATABASE_WORKER_PASSWORD` before `db:dev:bootstrap` to override them. These are
development-only credentials.

## Quick start (Docker PostgreSQL, Redis, MinIO)

```bash
cd infra
cp .env.example .env               # replace every sample secret
docker compose up -d
cd ..

export DATABASE_MIGRATION_URL='postgresql://taxsuite:...@localhost:5432/taxsuite'
pnpm db:migrate
pnpm db:dev:bootstrap
```

## Commands

```bash
pnpm dev            # web (3000) + API (3001)
pnpm dev:worker     # worker; requires REDIS_URL and DATABASE_WORKER_URL

pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test           # database suites require DATABASE_APP_URL under CI=true

pnpm validate:rules
pnpm validate:fixtures
pnpm validate:openapi
pnpm generate:api   # regenerate the typed client from api/openapi.yaml
pnpm import:case    # import an attested, anonymised golden case

pnpm verify         # provision DB, migrate, bootstrap roles, run every gate
```

`pnpm verify` is the full local gate. It starts the embedded database if needed, migrates as
`DATABASE_MIGRATION_URL`, bootstraps the restricted roles, then runs
format/lint/validators/typecheck/build/tests with `CI=true` and both runtime URLs. Use
`SKIP_DB_INTEGRATION_TESTS=true` only for an intentional local skip; CI never allows it.

## Database roles

| Variable                 | Used by                    | May                                                            |
| ------------------------ | -------------------------- | -------------------------------------------------------------- |
| `DATABASE_MIGRATION_URL` | migrations, role bootstrap | create/alter schema                                            |
| `DATABASE_APP_URL`       | API                        | DML on application tables, no schema changes, no ledger writes |
| `DATABASE_WORKER_URL`    | worker                     | same as API                                                    |

The API and worker refuse to start if their role is a superuser, has `BYPASSRLS`, or owns
application tables. Runtime roles never fall back to the migration or legacy `DATABASE_URL`.

## Environment

Start from [`infra/.env.example`](infra/.env.example). Notable variables:

- `SCANNER_DRIVER`: `clamav` is mandatory in production (`CLAMAV_HOST`, optional
  `CLAMAV_PORT`/`CLAMAV_TIMEOUT_MS`). Development may use `signature`; `unconfigured` fails
  closed so uploads stay quarantined.
- `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI`: unset keeps the API
  closed. No live Keycloak realm is configured in this repository.
- `RATE_LIMIT_DISABLED`: automated tests only.

Secrets belong in environment-specific configuration, never in the repository.

## Repository layout

| Path                                         | Contents                                                                |
| -------------------------------------------- | ----------------------------------------------------------------------- |
| `apps/web`                                   | Next.js 16 workspace: dashboard, case intake, single-canvas case sheet  |
| `apps/api`                                   | NestJS 12 API under `/api/v1`                                           |
| `apps/worker`                                | BullMQ worker entry points (`document.extract`)                         |
| `packages/application`                       | Services: clients, cases, documents, extraction, tax inputs             |
| `packages/security`                          | OIDC, sessions, RBAC, field protection, scanners                        |
| `packages/database`                          | Pool factory, migrations, tenant helpers, role guard                    |
| `packages/document-ingestion`                | Extractor registry, production factory, Form 16 PDF parser              |
| `packages/tax-engine`                        | Pure decimal engine, trace, routing, AY 2026-27 release R1 (unverified) |
| `packages/itr-adapters`                      | ITR-1, ITR-2, ITR-4 AY 2026-27 JSON drafts and portal rule checks       |
| `packages/validation`                        | Pinned schema releases, structural and business validators              |
| `packages/tax-rules`, `packages/qa-fixtures` | Rule/release metadata contracts; golden fixtures and reference diffs    |
| `database/`                                  | Migrations `001`–`021`                                                  |
| `api/openapi.yaml`                           | OpenAPI 3.1 contract                                                    |
| `knowledge-base/`                            | Authoritative project knowledge base                                    |

## Ground rules

- Statutory sources, effective dates and official schemas are cited before implementation;
  ambiguity becomes `LEGAL_SOURCE_REQUIRED`, not a guess.
- AY 2026-27 (FY 2025-26) is governed by the Income-tax Act, 1961; Tax Year 2026-27 by the
  Income-tax Act, 2025. Frameworks are never mixed.
- Tax computation is independent of ITR serialization; domain code is pure, deterministic and
  decimal-only.
- Extracted facts are proposals until a preparer confirms them; approvals bind a payload hash.
- Manual filing only; no ERI transmission, portal automation or credential storage.
- No client data, real PANs or invented expected results in fixtures or tests.

## Documentation

- [`docs/DIRECTION_2026-11-27_BUILD_THEN_OWNER_VERIFY.md`](docs/DIRECTION_2026-11-27_BUILD_THEN_OWNER_VERIFY.md) — current operating model (build, then owner verifies)
- [`docs/VERIFICATION_REGISTER.md`](docs/VERIFICATION_REGISTER.md) and [`docs/ASSUMPTION_REGISTER.md`](docs/ASSUMPTION_REGISTER.md) — what is verified and what is assumed
- [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) — status, evidence and plan up to the direction reset
- [`docs/BACKLOG_RECONCILIATION.md`](docs/BACKLOG_RECONCILIATION.md) — ticket-by-ticket evidence
- [`docs/RBAC.md`](docs/RBAC.md) — roles, permissions and endpoint authorisation
- [`docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`](docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md) — CA intake
- [`docs/WAVE1.5_DOCUMENT_INTELLIGENCE_CHECKPOINT_2026-11-21.md`](docs/WAVE1.5_DOCUMENT_INTELLIGENCE_CHECKPOINT_2026-11-21.md)
  — dated runtime evidence
- [`AGENTS.md`](AGENTS.md) — operating rules R1–R15
