# Wave 0 closure / Wave 1 checkpoint — 21 November 2026

Scope: the section D–F work of the "Wave 0 Closure and Wave 1 Execution Directive"
dated 15 November 2026: client and case APIs, authentication and RBAC, the Draft-04
validation harness, OpenAPI remediation, legal-source retry and the CA golden-case
submission pack. This report states what was actually executed and observed. It does
not treat interfaces, contract-only endpoints or scaffolding as product functionality.

## 1. Ticket IDs advanced

| Ticket | Status | Evidence in this cycle |
| --- | --- | --- |
| PLAT-003 | In Progress | Migration 003 applied; 3 migrations and 36 tables verified live; 12 DB tests pass. |
| PLAT-004 | In Progress | All 58 OpenAPI warnings classified and resolved; typed client regenerated; contract tests pass. |
| SEC-001 | In Progress | Keycloak OIDC (PKCE, state, nonce, JWKS, MFA claims) implemented and tested against a fake provider; no live realm. |
| SEC-002 | In Progress | Session/permission guards, CSRF, tenant context and RLS proven through HTTP as the non-superuser role. |
| CASE-001 | In Progress | Client services, PostgreSQL repository and API with ETag and masked fields; integration-tested. |
| CASE-003 | In Progress | Case lifecycle, assignment rules, transition map and immutability; integration-tested. |
| ITR-003 | In Progress | Draft-04 harness with hash-pinned releases and separated business validation; 14 tests. |
| ITR-001 | In Progress | AY 2026-27 ITR-1 schema V1.1 parses as Draft-04; validation V1.0 pairing still unconfirmed. |
| QA-001A / QA-001C | Blocked | CA owner/reviewer action; submission pack ready, zero cases submitted. |
| QA-001B | Not Started | Intake tooling and submission pack ready; no case imported. |
| LSR-ITR1-02 | Source obtained | Enacted Finance Act 2025 retrieved from e-Gazette, archived and hashed; CA mapping pending. |

## 2. Files created or modified

Authentication and sessions:

- `apps/api/src/auth/auth-settings.ts`, `login-attempts.ts`, `auth.service.ts`, `auth.controller.ts`, `auth.tokens.ts` (new)
- `apps/api/src/auth/auth.module.ts`, `cookie-session.resolver.ts`, `session.guard.ts`, `permissions.guard.ts`, `cookies.ts` (modified)
- `apps/api/src/runtime.ts`, `apps/api/src/persistence/persistence.module.ts`, `apps/api/src/common/problem-details.filter.ts` (modified)
- `packages/application/src/errors.ts` (`UNAUTHENTICATED`), `sessions.ts`, `sessions.spec.ts` (new/modified)
- `packages/security/src/oidc.ts`, `oidc.spec.ts` (new)
- `packages/database/src/session-repository.ts`, `identity-repository.ts` (existing, wired into the API)
- `database/003_sessions_and_oidc.sql` (grants, BYPASSRLS preflight, session table, SECURITY DEFINER lookups)
- `packages/database/test/schema.integration.test.ts` (session isolation and pre-tenant lookup tests)
- `apps/api/test/auth.integration.test.ts`, `apps/api/test/cookie-session.resolver.spec.ts` (new)

Clients, cases and API contract:

- `apps/api/src/clients/*`, `apps/api/src/tax-cases/*`, `packages/application/src/clients.ts`, `tax-cases.ts`, `packages/database/src/client-repository.ts`, `tax-case-repository.ts`
- `api/openapi.yaml` (62 operations: operationIds, 401/403 responses, auth endpoints and security schemes, tag descriptions, licence)
- `.redocly.lint-ignore.yaml` (new; 4 justified ignores)
- `packages/api-client/src/schema.d.ts` (regenerated)
- `packages/validation/src/validation.spec.ts` (build fix only)

Documentation and environment:

- `README.md`, `docs/RBAC.md`, `infra/.env.example`
- `docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md` (new)
- `docs/BACKLOG_RECONCILIATION.md`, `docs/backlog.csv`

Knowledge base and legal sources:

- `knowledge-base/03_Finance_Acts/Finance_Act_2025.pdf` (new, verified)
- `knowledge-base/03_Finance_Acts/FINANCE_ACT_REGISTER.md`
- `knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR-1_LEGAL_SOURCE_MATRIX.md`
- `knowledge-base/10_Source_Register/source_manifest.json`, `source_register.csv`, `SOURCE_REGISTER_README.md`, `KNOWN_GAPS_AND_RESEARCH_BACKLOG.md`
- `knowledge-base/10_Source_Register/download_log.json`, `download_log_2026-11-15.json` (archived), `retrieval_retry_2026-11-21.json` (new)
- `knowledge-base/LOCAL_FILE_CHECKSUMS.sha256` (79 entries refreshed)

## 3. Commands executed

```text
pnpm build                      -> 14/14 tasks
pnpm typecheck                  -> 21/21 tasks
pnpm lint                       -> pass
pnpm format:check               -> pass
pnpm validate:openapi           -> valid; 58 warnings resolved; 4 explicitly ignored
pnpm generate:api               -> schema.d.ts regenerated
pnpm validate:rules             -> pass (no rule files)
pnpm validate:fixtures          -> pass (0/25 cases)
pnpm db:dev:status              -> running on port 55432
pnpm --filter @taxsuite/api test (DATABASE_APP_URL=taxsuite_app)
pnpm --filter @taxsuite/{application,security,validation,database,qa-fixtures} test
python knowledge-base/tools/fetch_official_sources.py --only primary_legislation --retries 1
```

## 4. Live database and API evidence

Embedded PostgreSQL 16.15 on 127.0.0.1:55432, verified by direct query:

- `schema_migrations`: `001_initial_schema`, `002_row_level_security`, `003_sessions_and_oidc`.
- 36 base tables in `public`; 28 tables have `FORCE ROW LEVEL SECURITY`.
- Roles: `taxsuite` is superuser (migration owner, required by the SECURITY DEFINER preflight); `taxsuite_app` is not a superuser and is the API/test role.

Test results, all run against that database unless noted:

| Suite | Result | Notes |
| --- | --- | --- |
| API | 23/23 | 4 contract, 10 workflow, 4 auth, 5 resolver tests; workflow and auth use real PostgreSQL as `taxsuite_app` |
| Database | 12/12 | Migration order, RLS isolation, pooled-connection reuse, session pre-tenant lookup |
| Application | 42/42 | Clients, cases, sessions, jobs, upload intents, problem details |
| Security | 36/36 | RBAC, field protection, maker-checker, principal, tenant context, OIDC |
| Validation | 14/14 | Draft-04 and business-rule separation |
| QA fixtures | 21 passed, 1 skipped | Intake, PAN scan, manifest validation |

Demonstrated HTTP behaviour (auth integration tests):

- `GET /api/v1/auth/login` returns 302 with an HttpOnly state cookie bound to a single-use attempt.
- `GET /api/v1/auth/callback` verifies state, exchanges the code with PKCE, verifies the ID token and issues session and CSRF cookies; the raw token is absent from the database (only the SHA-256 hash is stored).
- `GET /api/v1/auth/me` returns firm, user, roles, MFA state and expiry from the server session.
- Unsafe requests without `x-csrf-token` return 403; with the matching token a client is created (201).
- `POST /api/v1/auth/logout` revokes the session (200 `{revoked:true}`); `/auth/me` then returns 401.
- Replayed login state, mismatched state cookie and unknown OIDC subject are rejected (401/403).

Demonstrated database behaviour: cross-firm client and case reads return 404; permission denial returns 403; MFA-required roles without MFA return 403; stale ETag returns 412; approved/filed cases reject further edits; sessions and all firm-scoped tables stay invisible to a different tenant; SECURITY DEFINER lookups work before any tenant is set.

## 5. OpenAPI remediation

The original 58 warnings were classified as: `info-license` (1), `tag-description` (10), `operation-operationId` (25), `operation-4xx-response` (22).

Resolution:

- Added a proprietary licence identifier and descriptions for all eleven tags.
- Added a unique `operationId` to all 25 operations that lacked one (62 operations total now all have one: 58 original plus the 4 `/auth/*` operations).
- Added `401 Unauthorized` to all 60 operations that can fail authentication and `403 Forbidden` to all 59 that enforce a permission boundary, using new `Unauthorized`/`Forbidden` components; added `ServiceUnavailable`. The three unauthenticated operations are `/health`, `/auth/login` and `/auth/callback`; `/auth/me` documents 401 only because no permission can forbid reading the caller's own session.
- Documented the four implemented `/auth/*` endpoints, the opaque bearer/cookie security schemes, the CSRF header and the session response.
- Recorded four justified exceptions in `.redocly.lint-ignore.yaml`: `/health` has no meaningful 4xx; `/auth/login` and `/auth/callback` are browser redirect endpoints whose success is 302.

`pnpm validate:openapi` now reports the description as valid with only the four explicit ignores. The typed client was regenerated; build, typecheck and contract tests pass.

## 6. Draft-04 validation results

`packages/validation` exposes a structural validator that:

- compiles only schemas declaring Draft-04 and verifies the schema bytes against the pinned SHA-256;
- supports Draft-04 semantics including boolean `exclusiveMinimum`;
- reports instance paths for violations;
- refuses malformed pins, non-JSON schema bytes and non-Draft-04 documents;
- keeps department business rules in a separate layer that runs only after structural validity, with duplicate-code rejection, warnings as non-blocking and zero production rules until an approved validation release exists.

14 tests pass. The archived ITR-1 schema V1.1 (13 August 2026) parses as Draft-04; the schema/validation pairing (V1.1 + V1.0) remains unconfirmed and no adapter exists.

## 7. Source-register corrections and hashes

- `FA-2025-ENACTED` was corrected from an HTML placeholder to the enacted PDF: Act No. 7 of 2025, assented 29 March 2025, Gazette of India Extraordinary Part II Section 1 No. 7, identifier `CG-DL-E-29032025-262125`, 90 pages.
- Official URL: `https://egazette.gov.in/WriteReadData/2025/262125.pdf`.
- SHA-256: `6eb45d58a1859b5a25ab3d4ce9a56726121662d76b2ce3ee3b87b66274d42dd6`; saved as `knowledge-base/03_Finance_Acts/Finance_Act_2025.pdf`.
- Identity was verified by rendering page 1, not by trusting the filename.
- A `thc.nic.in` candidate copy (SHA-256 `1b7c61b4…202204`) was downloaded and rejected: it is not the publisher and its embedded XMP creation date (2024-08-08) is inconsistent with the enacted Act. It was not archived as a legal source.
- The CBDT host still returns HTTP 403 for the consolidated Acts, Finance Act 2026 and Rules 2026; no authentication or access control was bypassed. India Code search and browser navigation timed out. The principal Rules 1962 chain was not retrieved.
- `download_log_2026-11-15.json` preserves the original run; `download_log.json` records the 21 November manifest run; `retrieval_retry_2026-11-21.json` records every attempt and outcome.
- `LOCAL_FILE_CHECKSUMS.sha256` was recomputed and now covers 79 entries, including the new PDF and retry logs.

## 8. Golden-case progress

- `docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md` defines the five-case first batch, coverage slots, anonymisation rules, expected-result format, attestation, intake commands, acceptance/rejection criteria, expansion to twenty-five and open questions for the CA.
- The intake CLI (`pnpm import:case`) copies allowlisted files, hashes them and rejects PAN-shaped text; 21 tests cover it.
- Progress is **0 of 25 cases**: no case, input or expected result was fabricated.

## 9. Demonstrated functionality vs. not implemented

Working now: health; client create/read/list/update with masking; tax-case open/read/list/update with transitions; OIDC login/callback/logout/me with server sessions, CSRF, MFA gating and RBAC; tenant isolation with RLS; maker-checker logic in the application layer.

Not implemented (contract-only or absent): documents/upload intents and extraction jobs at runtime, facts and tax-input APIs, reconciliation, computation, return packaging, official validation of payloads, review UI, JSON export, filing records, Redis/BullMQ processing, MinIO storage and any tax provision.

## 10. Decisions required from the owner

1. Keycloak realm, client IDs, redirect URIs, cookie domain and live-realm provisioning.
2. Confirm session lifetime values (480 minutes absolute / 30 minutes idle) and the refresh policy.
3. MFA method policy (TOTP/WebAuthn) and recovery procedure.
4. Whether `REVIEWER` may confirm extracted facts without a preparer.
5. Formal approval of the RBAC matrix, including ADMIN's exclusion from `package:approve` and `filing:record`.
6. An authorised path to obtain the blocked CBDT documents (consolidated Act 1961, Rules 1962 chain, Finance Act 2026, schema-change note) from an office browser session.
7. Confirmation of the ITR-1 schema V1.1 / validation V1.0 pairing, or the approved alternative release pair.
8. CA selection and internal-use permission for the five first-batch cases, the reviewer who signs expected results, and maker-checker independence when preparer and reviewer are the same person.

## 11. Blockers

- CBDT host-level 403; India Code and Interactive Gazette search timeouts; Rules 1962 chain unavailable from this network.
- No live Keycloak realm, so no real federated login or MFA has been exercised.
- No CA-supplied cases or expected results.
- Docker, Redis and MinIO are unavailable in this environment.

## 12. Recommended next tasks

1. Implement the Redis/BullMQ adapter and MinIO/S3 storage adapter behind the existing interfaces, then register documents and run extraction jobs end to end (DOC-002, DOC-004, JOB-001).
2. Persist and expose case input APIs (facts, income items, capital transactions, deductions, credits, losses, elections) with the Draft-04 harness wired to a pinned release.
3. Complete reconciliation and calculation input snapshot assembly once legal rules are CA-approved.
4. Intake the first five golden cases when the CA submits them and validate them with `pnpm validate:fixtures`.
5. Close the legal-source tickets through the owner's authorised retrieval path; only then author rule releases and start the ITR-1 adapter.
6. Connect a live Keycloak realm in a non-production environment and rerun the auth integration suite against it.
