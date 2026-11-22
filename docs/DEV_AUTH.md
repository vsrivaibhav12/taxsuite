# Development authentication (P4)

Local development sign-in for browser work, plus the repeatable Playwright suite (`pnpm test:e2e`)
added in Increment 1. It is **not** a production identity provider and contains no client data.

## What it is

- A loopback-only OpenID Connect provider implemented in `scripts/lib/dev-idp.mjs` and started by
  `scripts/dev-idp.mjs`.
- The production API authorization-code flow is used unchanged: `/api/v1/auth/login` →
  provider `/authorize` → `/api/v1/auth/callback` → server-side session and CSRF cookies →
  `CookieSessionResolver`, `SessionGuard` and `PermissionsGuard`.
- No development login route, resolver override or guard bypass exists in `apps/api`. Production
  OIDC configuration and the Keycloak-based architecture are untouched.

Keycloak itself is not used in this environment: there is no JDK or Docker runtime and no Keycloak
service in the Compose file. Installing them is outside the project's tool scope, so the plan's
approved fallback (a development-only provider that cannot start in production) is implemented.

## Commands

```bash
pnpm dev:auth           # provision DB, migrate, seed, start IdP + API + web
pnpm dev:auth:status
pnpm dev:auth:down      # stops web, API and IdP; PostgreSQL keeps running
pnpm db:dev:down        # stops the embedded PostgreSQL instance
```

Then open `http://127.0.0.1:3000/api/v1/auth/login?returnTo=/` and choose an account. Logs are in
`.dev/dev-auth/logs/`. Generated configuration and keys are in `.dev/dev-auth.env` (gitignored).

Prerequisites: `pnpm install` has run. `pnpm dev:auth` starts embedded PostgreSQL when it is not
reachable, runs migrations and `scripts/db-bootstrap.mjs`, seeds, rebuilds the API, then starts the
three services. The API runs its `tsc` output because `tsx`/esbuild cannot emit the decorator
metadata Nest DI requires; `pnpm --filter @taxsuite/api dev` now performs the same build-and-run.
The launcher refuses to start on an occupied port and counts a recorded PID as its own only when the
process command line matches that service, so a reused PID is never skipped or killed.

## Verified sign-in (Increment 0)

Exercised over HTTP through the web proxy against embedded PostgreSQL on 2026-11-22:

- `GET /api/v1/auth/login` → 302 to the dev IdP with a `taxsuite_login` state cookie.
- Account picker → `/authorize/decision` → callback → `taxsuite_session` (HttpOnly) and
  `taxsuite_csrf` cookies; `GET /api/v1/auth/me` returns `roles: ["REVIEWER"]`,
  `mfaSatisfied: true`.
- `dev-reviewer-no-mfa` signs in but `/auth/me` and `/clients` return 403
  `Multi-factor authentication is required…`.
- `POST /auth/logout` without the `x-csrf-token` header returns 403 `CSRF token is missing or
  invalid`; with the header it returns `{"revoked":true}`, and `/auth/me` then returns 401.

## Browser verification (Increment 1)

`pnpm test:e2e` provisions the database, seeds, builds the API and web app, starts the IdP plus the
built services, creates one storage state per synthetic account, prepares synthetic Form 16 and
computation workflows, runs Playwright (17 tests), and tears the services down. Screenshots for
review live in `docs/evidence/p4/`; traces stay in the ignored `test-results/`. Local runs use the
installed Chrome channel and CI uses the downloaded Chromium; `E2E_BROWSER=chrome|chromium`
overrides. The stack sets `RATE_LIMIT_MULTIPLIER=10` because every navigation probes `/auth/me`;
the limiter stays enabled and is unit-tested. `docs/P4_USABILITY_REPORT.md` records the scenarios,
results and open usability findings. Sign-out, the account loop and preserved `returnTo` are
exercised in the browser, not only over HTTP.

## Synthetic accounts

| Account | Role | Second factor |
| --- | --- | --- |
| `dev-preparer` | TAX_PREPARER | yes (`amr: pwd, otp`) |
| `dev-reviewer` | REVIEWER | yes |
| `dev-reviewer-no-mfa` | REVIEWER | no (proves the MFA refusal path) |
| `dev-partner` | PARTNER | yes |
| `dev-admin` | ADMIN | yes |
| `dev-auditor` | AUDITOR | yes |

All accounts belong to the synthetic firm `SVMD Dev Firm` and the obvious demo record
`Synthetic Dev Client`, created by `scripts/dev-seed.mjs`. The demo case uses `TY2026-27`
(Income-tax Act, 2025). `FY2025-26` (Act, 1961) is seeded as a separate open period; the two are
never mixed.

The seed refuses `NODE_ENV=production`, requires `DEV_SEED_ALLOW=true`, and accepts only loopback
database hosts. It is idempotent and stores no PAN or real personal data.

## Security properties of the development provider

- Refuses to construct when `NODE_ENV=production`; the CLI also requires `DEV_IDP_ENABLED=true`.
- Binds `127.0.0.1` only and refuses to run without the explicit flag.
- Exact-match redirect-URI allowlist (`/api/v1/auth/callback` on ports 3000 and 3100 by default).
- Authorization-code flow with PKCE S256 only; `plain` is rejected.
- One-time authorization codes, 60-second code lifetime, 10-minute pending-request lifetime,
  bounded in-memory stores and duplicate-state rejection.
- ID tokens are RS256-signed with an ephemeral key generated at startup and expose `iss`, `aud`,
  `sub`, `nonce`, `amr`, `auth_time`, `iat` and `exp`. The API verifies signature, issuer,
  audience, expiry and nonce with the discovered JWKS, as in production.
- Denied sign-in returns `error=access_denied`; unlisted redirect URIs are rejected with 400 and
  are never used in a redirect (no open redirect).
- No tokens, codes or keys are logged. The generated env file contains development-only keys.

Server-side CSRF enforcement, RLS, role permissions, session expiry and role-level MFA are not
modified. `dev-reviewer-no-mfa` demonstrates that a REVIEWER without a second factor receives 403
from `SessionGuard`.

## ADR-029 status

Role-level MFA is **not** fresh step-up compliance. ADR-029 remains partially unimplemented:
`auth_time`/`acr`/`amr` are not persisted on `user_sessions`, no freshness window is adopted, stale
approvals are not refused, and the refusal tests do not exist. This is recorded in `docs/RBAC.md`;
the development provider must not be used as evidence that step-up is enforced.

## Limitations

- The provider is a test double, not Keycloak; a deployment-level Keycloak/OIDC tenant is still
  required for production verification.
- Signing keys are ephemeral per IdP restart; already-issued server-side sessions survive, new
  logins require the running provider.
- No production browser automation: the Playwright suite drives the loopback provider only, with
  synthetic identities and data.
- Wizard drafts are React state only; WF-001B server-side draft/resume is required before real
  client use. `localStorage`/`sessionStorage` must not hold taxpayer information.
- Do not enter real client data; synthetic fixtures only (R12, R15).
