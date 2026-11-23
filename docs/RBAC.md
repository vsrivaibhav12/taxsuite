# Authentication, sessions and role-based access control

Status: **decided and enforced for client, case, document and tax-input APIs.** Keycloak is the selected
identity provider (ADR-021). The OIDC authorization-code login flow, server-side
sessions, CSRF enforcement and role checks are implemented and tested against a
fake OIDC client; no live Keycloak realm has been connected yet. Without
`OIDC_ISSUER`/`OIDC_CLIENT_ID`/`OIDC_REDIRECT_URI` (or an injected provider) the
resolver remains `UnconfiguredSessionResolver`, which fails closed: every
workflow request is rejected with `401`.

## Decisions (ADR-021–ADR-026)

| ADR | Decision |
| --- | --- |
| ADR-021 | Self-hosted Keycloak using OIDC. Provider details stay behind `AuthProvider`/`SessionResolver`; no Keycloak type crosses a domain boundary. |
| ADR-022 | MFA is mandatory for `ADMIN`, `REVIEWER` and `PARTNER` (the roles that can approve are REVIEWER/PARTNER; ADMIN is included by explicit owner decision). |
| ADR-023 | Server-managed sessions, `HttpOnly` + `Secure` + `SameSite` cookies, CSRF protection, revocation and bounded expiry. Opaque session tokens are stored hashed in PostgreSQL. |
| ADR-024 | `ADMIN` does **not** receive `package:approve` or `filing:record`. Administrative privilege never confers return-approval authority. |
| ADR-025 | Office-hosted deployment behind internal HTTPS; initially LAN-only. |
| ADR-026 | Tenant identity comes only from the authenticated server session. RLS remains transaction-scoped; a firm ID supplied by the browser is never trusted. |
| ADR-028 | Sessions expire after 480 minutes absolute and 30 minutes idle. Idle activity never extends the absolute lifetime. |
| ADR-029 | WebAuthn is preferred, TOTP is the fallback, and sensitive approvals require a fresh step-up assertion. Freshness is not yet enforced on computation approvals; see [Step-up assertions](#step-up-assertions-adr-029). |
| ADR-030 | REVIEWER may confirm extracted facts with evidence. Final approval is refused to the preparer or anyone who substantively modified the confirmed inputs. |

## Roles

The six role codes mirror the `firm_memberships.role_code` CHECK constraint in
`database/001_initial_schema.sql`.

| Role | Purpose | MFA |
| --- | --- | --- |
| `ADMIN` | Firm administration, membership and configuration. | Required |
| `PARTNER` | Firm principal; may prepare, review and administer. | Required |
| `TAX_PREPARER` | Prepares client data, computations and draft return packages. | Not required |
| `REVIEWER` | Reviews, confirms facts and approves return packages. | Required |
| `AUDITOR` | Read-only access including audit trail. | Not required |
| `READ_ONLY` | Read-only access to clients, cases and documents. | Not required |

## Permission matrix

Defined in `packages/security/src/rbac.ts` (`ROLE_PERMISSIONS`) and locked by
`rbac.spec.ts`.

| Permission | ADMIN | PARTNER | TAX_PREPARER | REVIEWER | AUDITOR | READ_ONLY |
| --- | --- | --- | --- | --- | --- | --- |
| `client:read` | yes | yes | yes | yes | yes | yes |
| `case:read` | yes | yes | yes | yes | yes | yes |
| `document:read` | yes | yes | yes | yes | yes | yes |
| `audit:read` | yes | yes | yes | yes | yes | yes |
| `client:write` | yes | yes | yes | no | no | no |
| `case:write` | yes | yes | yes | no | no | no |
| `document:write` | yes | yes | yes | no | no | no |
| `fact:confirm` | yes | yes | yes | yes | no | no |
| `calculation:run` | yes | yes | yes | no | no | no |
| `package:download` | yes | yes | yes | yes | no | no |
| `package:approve` | **no** | yes | no | yes | no | no |
| `filing:record` | **no** | yes | no | yes | no | no |
| `admin:manage` | yes | yes | no | no | no | no |

Notes:

- A principal with several roles receives the union of their permissions.
- `ADMIN` combines administrative rights with preparer rights; it deliberately
  does not combine with reviewer rights (ADR-024). An administrator who must
  approve also needs an explicit `REVIEWER` or `PARTNER` membership.
- Preparation and approval are separate permissions; `approvePackage` still
  rejects self-approval even for a dual-role principal.
- Facts may be proposed by extraction but only confirmed through an explicit
  actor action. A REVIEWER can accept, correct or reject an extracted fact;
  the extraction result never becomes a confirmed tax fact on its own. Final
  return approval additionally excludes the preparer and any actor who
  substantively modified the final inputs (ADR-030).
- `AUDITOR` and `READ_ONLY` hold the same permissions today. Keeping the codes
  separate preserves the audit distinction.

## Request enforcement

`apps/api/src/auth/` implements the boundary:

1. `SessionGuard` (global) skips routes marked `@Public()` (`/health`,
   `/auth/login`, `/auth/callback`). For all other routes it resolves a
   `ServerSession` through the injected `SessionResolver`, rejects a missing or
   expired session with `401`, enforces mandatory MFA for
   `ADMIN`/`REVIEWER`/`PARTNER` with `403`, and attaches the session to the
   request. The browser supplies only an opaque session cookie or bearer token;
   it never supplies firm, user or role fields.
2. `CookieSessionResolver` reads the `HttpOnly` session cookie, resolves it
   through `SessionService`, re-reads the current membership on every request,
   and requires the double-submit CSRF header (`x-csrf-token`, hash-bound to the
   session) on `POST`/`PUT`/`PATCH`/`DELETE`.
3. `PermissionsGuard` (global) reads `@RequirePermission(...)` metadata and
   checks `can(principal, permission)`. Failures are `403` problem+json.
4. Controllers derive `ActorContext` (`firmId`, `userId`) exclusively from the
   server session and pass it to application services.
5. Repositories scope every statement with `withTenant(pool, firmId, …)`, which
   sets `app.current_firm_id` transaction-locally. Migration
   `002_row_level_security.sql` forces fail-closed RLS on every firm-scoped
   table. The API connects as the non-superuser `taxsuite_app` role.

Implemented endpoints:

| Endpoint | Permission | Notes |
| --- | --- | --- |
| `GET /api/v1/auth/login` | public | Redirects to the OIDC provider; state/nonce/PKCE verifier stay server-side; short-lived `HttpOnly` state cookie. |
| `GET /api/v1/auth/callback` | public | Validates state, exchanges the code, verifies the ID token and nonce, provisions the session, sets session + CSRF cookies. |
| `POST /api/v1/auth/logout` | session | Revokes the server session and clears cookies; requires CSRF. |
| `GET /api/v1/auth/me` | session | Returns user, firm, roles, MFA state and expiry from the server session. |
| `GET /api/v1/clients` | `client:read` | Keyset page, search by display name. |
| `POST /api/v1/clients` | `client:write` | PAN/email/mobile protected before persistence; returns `ETag`. |
| `GET /api/v1/clients/{id}` | `client:read` | `404` outside the authenticated firm. |
| `PATCH /api/v1/clients/{id}` | `client:write` | Requires `If-Match`; stale token returns `412`. |
| `GET /api/v1/tax-cases` | `case:read` | Filters, keyset page. |
| `POST /api/v1/tax-cases` | `case:write` | Open period, client-in-firm, role-checked assignments, no self-review. |
| `GET /api/v1/tax-cases/{id}` | `case:read` | `404` outside the authenticated firm. |
| `PATCH /api/v1/tax-cases/{id}` | `case:write` | `If-Match` version; published transition map; approved/filed cases immutable. |
| `POST /api/v1/tax-cases/{caseId}/documents/upload-intents` | `document:write` | Issues a single-use, expiring upload token and server-controlled object key. |
| `PUT /api/v1/document-uploads/{token}` | `document:write` | Raw `application/octet-stream`; scans before retention; infected or unscannable content quarantines the document, deletes bytes and returns `422`. |
| `GET /api/v1/tax-cases/{caseId}/documents` | `document:read` | Lists case documents inside the session firm. |
| `POST /api/v1/tax-cases/{caseId}/documents` | `document:write` | Re-verifies size/MIME/SHA-256, dedupes, requires a `CLEAN` scan, audits and returns the extraction job. |
| `GET /api/v1/documents/{documentId}` | `document:read` | Metadata only; `404` outside the firm. Quarantined bytes are never downloadable (`409`). |
| `GET /api/v1/documents/{documentId}/content` | `document:read` | Authenticated streaming with `ETag` and `X-Content-SHA256`; no public or signed URL. |
| `POST /api/v1/documents/{documentId}/scan` | `document:write` | Re-scans retained bytes; missing or quarantined content returns `409`. |
| `POST /api/v1/documents/{documentId}/process` | `document:write` | Re-runs extraction with an `Idempotency-Key`; an active job for the same content returns the existing job. |
| `GET /api/v1/documents/{documentId}/extraction` | `document:read` | Extraction runs and pending proposals with locators and confidence. |
| `POST /api/v1/documents/{documentId}/extracted-facts/{factId}/review` | `fact:confirm` | `ACCEPT`/`CORRECT`/`REJECT`; only accept/correct create a confirmed tax fact; each decision appends history. |
| `GET /api/v1/documents/{documentId}/extracted-facts/{factId}/history` | `document:read` | Append-only review decisions, newest first. |
| `GET /api/v1/jobs/{jobId}` | `document:read` | Durable job state inside the firm, including heartbeat, lease, timeout and replay count. |
| `POST /api/v1/jobs/{jobId}/replay` | `case:write` | Replays `FAILED`, `DEAD_LETTER` or lease-expired jobs as a child job; requires an `Idempotency-Key`. |
| `GET /api/v1/tax-cases/{caseId}/facts` | `case:read` | Confirmed facts; `status` filter. |
| `POST /api/v1/tax-cases/{caseId}/facts` | `case:write` | Manual fact creation with provenance. |
| `POST /api/v1/tax-cases/{caseId}/facts/{factId}/confirm` | `fact:confirm` | Confirms a proposal with actor and source reference. |
| `GET/POST/PATCH/DELETE /api/v1/tax-cases/{caseId}/income-items[/{itemId}]` | `case:read` / `case:write` | ETag concurrency, revisions, firm/case scope. |
| `GET/POST/PATCH/DELETE /api/v1/tax-cases/{caseId}/deductions[/{itemId}]` | `case:read` / `case:write` | Same pattern. |
| `GET/POST/PATCH/DELETE /api/v1/tax-cases/{caseId}/tax-credits[/{itemId}]` | `case:read` / `case:write` | Same pattern. |
| `GET/POST/PATCH/DELETE /api/v1/tax-cases/{caseId}/elections[/{itemId}]` | `case:read` / `case:write` | Same pattern. |
| `GET /api/v1/tax-cases/{caseId}/input-snapshot-requirements` | `case:read` | Completeness blockers and a stable override token (SHA-256 of the blocker set). |
| `POST /api/v1/tax-cases/{caseId}/input-snapshots` | `case:write` | Freezes confirmed inputs with a canonical SHA-256; `INCOMPLETE` requires the current token and a reason, both recorded in the snapshot. |
| `GET /api/v1/tax-cases/{caseId}/input-snapshots[/{snapshotId}]` | `case:read` | Immutable snapshots. |
| `POST /api/v1/tax-cases/{caseId}/calculations` | `calculation:run` | Runs the engine from a confirmed snapshot and named release; `ETag` is the result SHA-256. FINAL requires a READY_FOR_REVIEW case and a statutory release; the only resolvable release is `ENGINE-TEST-NON-STATUTORY` outside production. |
| `GET /api/v1/tax-cases/{caseId}/calculations[/{runId}]` | `calculation:run` | Persisted runs with pinned snapshot/release/input/result hashes, trace and approvals; `404` outside the firm. |
| `POST /api/v1/tax-cases/{caseId}/calculations/{runId}/approvals` | `package:approve` | Maker-checker decision bound to run and hashes. Also requires an MFA-elevated session and a REVIEWER/PARTNER role; no self-approval, no duplicate active decision; engineering runs record an `ENGINEERING_ACKNOWLEDGEMENT`. |
| `POST /api/v1/tax-cases/{caseId}/reconciliations` | `case:write` | Runs `FORM16_TDS_VS_TAX_CREDITS` or `FORM16_SALARY_VS_INCOME_ITEMS`. |
| `GET /api/v1/tax-cases/{caseId}/reconciliations/{runId}[/items]` | `case:read` | Run summary and paginated items. |
| `PATCH /api/v1/tax-cases/{caseId}/reconciliations/{runId}/items/{itemId}` | `case:write` | Resolves an item (`ACCEPTED`/`CORRECTED`/`WAIVED`/`ESCALATED`) with a mandatory note and `If-Match`; stale version returns `412`; revisions are append-only. |

Contract-only resources (`capital-transactions`, `losses`, return packages and
filing records) document permissions but have no controller; calling them
returns `404`. Calculations are implemented as described above.

### Step-up assertions (ADR-029)

`POST /api/v1/tax-cases/{caseId}/calculations/{runId}/approvals` is mounted and
protected by `package:approve`, the global role-MFA check (ADR-022) and the
maker-checker rules in `ComputationService`: no self-approval, no duplicate
active decision, and the decision binds the run, snapshot, release, input and
output hashes.

ADR-029 additionally requires a fresh step-up assertion for sensitive
approvals. That assertion is **not yet enforced on this endpoint**: a
`ServerSession` carries only `mfaSatisfied`, and the approval request carries
no `auth_time`/`acr` freshness proof. Computation decisions, including an
`ENGINEERING_ACKNOWLEDGEMENT` on an engineering-test run, are treated as
sensitive approvals within ADR-029; the missing check is an open enforcement
gap, not an exemption from the policy.

Remaining implementation scope:

1. Persist the OIDC `auth_time` (and `acr`/`amr` when present) on
   `user_sessions` at login and after step-up re-authentication.
2. Reject an approval with `403` when the last authentication is older than the
   approved freshness window. The window is an owner decision; no duration is
   adopted yet.
3. Cover the stale-session refusal, the fresh-assertion success and
   invalidation-on-supersede in `apps/api/test/computations.integration.test.ts`.

Until those items land, the endpoint refuses sessions that have not satisfied
role MFA and every decision remains hash-bound; no weaker control is claimed.

## Sensitive identifiers

`packages/security/src/field-protector.ts` provides AES-256-GCM encryption with a
separate HMAC key for equality fingerprints. No plaintext fallback exists: when
`FIELD_ENCRYPTION_KEY` and `FIELD_FINGERPRINT_KEY` are absent,
`UnconfiguredFieldProtector` refuses to protect (API returns `503` for writes
that carry a PAN, email or mobile). Responses expose masked values only.

Every ciphertext carries the id of the key that made it (`FIELD_ENCRYPTION_KEY_ID`, default `k1`).
`FIELD_ENCRYPTION_KEYS_RETIRED` (`id:base64key,…`) lists older keys that must still decrypt. An
unavailable or unreadable key is reported as `503` for any endpoint, with no key detail in the response
and the cause in the server log. The encrypted taxpayer identity (migration 011) and frozen return
packages (migration 012) use the same protector. Identity values are readable only through the server
for `client:write` and `package:approve` roles, are masked in every browser response except the
identity editor itself, and every decrypt is written to `audit_events`.

## Session storage (migration 003)

`database/003_sessions_and_oidc.sql` adds:

- `user_sessions` (`id`, `user_id`, `firm_id`, `token_hash`, `csrf_hash`,
  `idp_subject`, `idp_realm`, `mfa_satisfied`, `created_at`, `last_seen_at`,
  `expires_at`, `revoked_at`) with RLS forced on `firm_id`. Only SHA-256 hashes
  of the opaque session and CSRF tokens are stored.
- `app_users.oidc_subject` and `app_users.oidc_realm` for Keycloak subject
  binding, unique per realm.
- `app_session_by_token_hash(text)` and `app_user_active_memberships(uuid)` as
  narrow `SECURITY DEFINER` lookups: sessions must be resolved before a tenant
  is known, and login must discover the identity's firm memberships. Both are
  executable only by the application role. Because they read `FORCE`-RLS
  tables, the migration fails fast unless its role is superuser or holds
  `BYPASSRLS` (the embedded development role does).

Sessions expire after `SESSION_TTL_MINUTES` (default 480) and after
`SESSION_IDLE_MINUTES` (default 30) without a request. Membership is re-read on
every request, so deactivating a membership invalidates existing sessions.
Roles and firm identity never come from the browser. `app_users.password_hash`
must not be used for local password authentication under ADR-021.

The web client keeps the session cookie `HttpOnly` and reads the CSRF cookie to
echo it in `x-csrf-token`. `SameSite=Lax` permits the top-level OIDC redirect
back to the callback while blocking cross-site form posts.

## Document intelligence storage (migration 005)

`database/005_document_intelligence.sql` adds scan state and review history:

- `source_documents.scan_status`, `scan_engine`, `scan_completed_at` and
  `scan_details_json`, plus `QUARANTINED` and `SCAN_FAILED` document statuses.
- `background_jobs.heartbeat_at`, `timeout_ms`, `lease_expires_at`,
  `replay_count`, `parent_job_id` and `content_sha256`, with a partial unique
  index preventing two active jobs for the same firm/case/content.
- `extracted_fact_history` with a `REVIEWED`/`ACCEPTED`/`CORRECTED`/`REJECTED`
  action check, a policy scoped to the case's firm and an append-only trigger.
- Reconciliation item resolution codes (`ACCEPTED`, `CORRECTED`, `WAIVED`,
  `ESCALATED`) and the extraction/snapshot/reconciliation revision entity types.

RLS is forced on the new history table; tenant scope is inherited from
`tax_cases.firm_id` rather than a duplicated column.

## Tests

- `packages/security/src/field-protector.spec.ts` — round-trip, tamper, key
  separation, masking, fail-closed.
- `packages/security/src/oidc.spec.ts` — discovery caching, PKCE authorization
  URL, code exchange, ID-token signature/issuer/audience/nonce verification,
  MFA claim derivation.
- `packages/security/src/rbac.spec.ts` — role matrix, ADMIN exclusion, MFA
  role policy, union semantics.
- `packages/application/src/sessions.spec.ts` — hashed token storage, unknown
  identity rejection, multi-firm ambiguity, revocation, absolute/idle expiry,
  membership removal, touch throttling.
- `apps/api/test/cookie-session.resolver.spec.ts` — cookie/bearer resolution,
  CSRF enforcement, unknown role rejection.
- `apps/api/test/auth.integration.test.ts` — real PostgreSQL as `taxsuite_app`:
  login redirect, state-cookie binding, one-time state, cookie issuance, hashed
  storage at rest, `/auth/me`, CSRF rejection, authenticated write, logout and
  revocation, unknown-subject rejection.
- `apps/api/test/workflow.integration.test.ts` — real PostgreSQL as
  `taxsuite_app`: cross-firm `404`, session expiry, mandatory MFA, permission
  denial, ETag conflicts, pooled-connection reuse.
- `packages/security/src/content-scanner.spec.ts` — clean/PDF-active-content
  findings, EICAR infection, magic mismatch and fail-closed unconfigured scanner.
- `apps/api/test/documents-workflow.integration.test.ts` — real PostgreSQL as
  `taxsuite_app`: reviewer denied `document:write`, preparer upload/registration,
  scan quarantine and byte deletion, PARTIAL PDF extraction, reviewer-only fact
  confirmation with append-only history, replay and idempotency, reconciliation
  resolution with `If-Match`, completeness overrides, structured-input revisions
  and cross-firm `404`.
- `packages/database/test/schema.integration.test.ts` — migration order,
  constraint and RLS checks including `user_sessions` isolation and the
  pre-tenant `SECURITY DEFINER` lookup.

## Remaining configuration

The 21 November owner decisions closed the four items previously listed here:
session lifetimes (ADR-028), MFA method and step-up (ADR-029), REVIEWER fact
confirmation (ADR-030) and ADMIN's exclusion from approval (ADR-024). What remains
is deployment configuration, not policy:

1. Keycloak realm, client IDs, redirect URIs and cookie domain for the office
   deployment; the environment keys are implemented but no realm exists yet.
2. WebAuthn/TOTP authenticator settings and the recovery procedure inside Keycloak.
3. Enforcement of the ADR-029 step-up assertion at the computation approval
   endpoint. The API exists; what remains is persisting `auth_time`/`acr` on
   sessions, choosing the freshness window and adding the refusal test (see
   "Step-up assertions" above).
