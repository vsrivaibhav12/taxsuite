# Stage 0A baseline verification report

Status: **Engineering baseline only — no statutory release implication.**
Command: `pnpm verify`
Run date: 2026-11-23
Host: Windows 11, embedded PostgreSQL 16.15 on `127.0.0.1:55432`
Runtime used for this run: Node.js `v26.13.0`, pnpm `12.21.0`

## Repository baseline

| Item | Value |
| --- | --- |
| Commit | `1635363542ef25c444759edbefb636b1e6873a7c` (`1635363`) |
| Working tree before Stage 0A edits | Clean |
| Branch | `main` |
| Git remote / push | None; local-only, as directed |
| Runtime-floor enforcement | Active; no timeout or runtime check was relaxed |

This verification was run before committing the Stage 0A documentation edits and is the baseline for the pre-edit tree.

## Result

**Passed.** Final verifier output: `Verification passed: restricted-role migrations, gates and integration tests.`

| Gate | Result |
| --- | --- |
| Existing development database migration check | 12 discovered, 0 newly applied |
| Restricted role bootstrap | `taxsuite_app` and `taxsuite_worker` ready |
| Prettier | Passed |
| ESLint | Passed |
| Rule/release validation | Passed; no live rule files or releases present |
| Fixture validation | Passed; 1 manifest, `1/25` initial target, ITR-1 `DRAFT` |
| OpenAPI lint | Passed; 4 explicitly ignored problems |
| Dev-auth and Node-support tests | 13 passed, 0 failed |
| Generated API client check | Generated schema matches `api/openapi.yaml` |
| Backlog count check | 77 tickets: 7 Done, 28 In Progress, 34 Not Started, 8 Blocked |
| Typecheck | 26/26 Turbo tasks successful |
| Build | 15/15 Turbo tasks successful |
| Restricted-role unit/integration suite | **807 passed, 1 skipped** |
| E2E database | Disposable database; migrations `001`–`012` applied |
| Browser E2E | **95 passed, 1 skipped**; skipped test is the headed-only PDF capture |

## Restricted-role package counts

| Package | Passed | Skipped |
| --- | ---: | ---: |
| `@taxsuite/api` | 163 | 0 |
| `@taxsuite/application` | 114 | 0 |
| `@taxsuite/database` | 16 | 0 |
| `@taxsuite/document-ingestion` | 69 | 0 |
| `@taxsuite/itr-adapters` | 13 | 0 |
| `@taxsuite/qa-fixtures` | 21 | 1 |
| `@taxsuite/security` | 40 | 0 |
| `@taxsuite/storage` | 10 | 0 |
| `@taxsuite/tax-engine` | 151 | 0 |
| `@taxsuite/tax-rules` | 26 | 0 |
| `@taxsuite/validation` | 14 | 0 |
| `@taxsuite/web` | 167 | 0 |
| `@taxsuite/worker` | 3 | 0 |
| **Total** | **807** | **1** |

## Runtime records kept separate

| Runtime | Record | Treatment |
| --- | --- | --- |
| Node 26.13.0 / pnpm 12.21.0 | Current Stage 0A run at `1635363`: **passed**, 807 unit/integration tests passed with 1 skipped; 95 browser tests passed with 1 headed-only skip. | Current baseline evidence. |
| Node 22.12.0 / pnpm 12.21.0 | The Stage 0A brief separately records a Node 22 PDF timeout. That observation was **not** part of the current Node 26 log and was not resolved by increasing a timeout. The checked-in runtime matrix also records a separate 2026-11-23 Node 22 full-verify pass at an earlier 776-test/58-browser baseline. These are distinct run records and must not be merged. | Keep separate; rerun the specific PDF scenario on Node 22 before drawing a runtime conclusion. |
| Node 24.11.1 / pnpm 12.21.0 | Historical runtime-matrix record: full `pnpm verify` passed with 776 unit/integration tests, 1 skipped, and 58 browser tests, 0 failures (2026-11-23). | Historical evidence for an earlier tree/count baseline, not evidence for commit `1635363`. |
| Node 24.22.1 / pnpm 12.21.0 | Historical Wave 1.5 checkpoint environment record only. | Environment evidence; not current full-verify acceptance. |
| Node 20.20.1 | Unsupported runtime; rejected by runtime enforcement. | Not acceptance. |

## Not verified

- Hosted GitHub Actions CI matrix: unverified; it has not run on a hosted runner.
- Docker, Redis/BullMQ live broker, MinIO/S3 live store, live ClamAV daemon and live Keycloak realm.
- Any statutory tax result, rule release, CA approval or official filing compatibility.

## Interpretation

The platform baseline is stable for engineering continuation. It remains legally blocked for statutory computation and filing: there is no live rule release, no CA-approved golden fixture, incomplete immutable legal-source coverage, and no approved ITR artefact pairing.
