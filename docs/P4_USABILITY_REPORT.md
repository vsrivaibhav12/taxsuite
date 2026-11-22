# P4 browser verification and usability report

**Date:** 2026-11-22
**Scope:** Increment 1 — Playwright integration and browser testing of the P4 sign-in, document-review,
computation-review, approval and permission scenarios. Synthetic data only; no client documents, PANs,
credentials or portal automation were involved.
**Runtime:** local loopback stack — embedded PostgreSQL `127.0.0.1:55432`, development OIDC provider
`127.0.0.1:4000`, built API `127.0.0.1:3001`, built web app `127.0.0.1:3000`.
**Command:** `pnpm test:e2e` (full build, migration, restricted-role bootstrap, synthetic seed, six
synthetic identities, browser suite, teardown).

## 1. Result

| Item | Result |
| --- | --- |
| Playwright tests | 17 passed, 0 failed (`e2e/01`–`e2e/06`) |
| Browser | installed Chrome locally; Chromium in CI |
| Evidence | 7 curated screenshots in `docs/evidence/p4/`, re-taken on every run |
| Raw artefacts | traces and failure screenshots only under ignored `test-results/` |
| Secrets | storage states and stack logs stay under ignored `.dev/`; nothing committed |
| Command integration | `pnpm test:e2e` runs directly and inside `pnpm verify`; CI runs it after `pnpm build` |

## 2. Scenarios exercised through the browser

1. Sign-in with every synthetic role (preparer, reviewer, partner, administrator, auditor) and sign-out;
   the session bar shows the authenticated roles and MFA state.
2. Requested destination preserved through sign-in; provider-denied sign-in returns to `/sign-in` with a
   message and no session; an expired session redirects with the original `returnTo`.
3. Reviewer identity without a second factor is refused with the MFA message and cannot open document review.
4. A fact decision submitted without the CSRF cookie is rejected and the fact stays `PENDING`.
5. Accept, correct and reject extracted facts; review history shows decision, actor and reason.
6. Engineering computation review shows the `NOT A TAX RESULT` badge and banner, pinned provenance
   (snapshot, release, input and result hashes), totals and a non-empty computation trace.
7. Approval controls are absent on a superseded run; the reviewer API call for a superseded run returns 409.
8. Maker-checker approval records an `ENGINEERING_ACKNOWLEDGEMENT` and exposes the active decision.
9. Permission boundaries: preparer, administrator and auditor cannot perform `package:approve`; the maker
   cannot decide on their own run; an auditor can read a document but cannot `fact:confirm`.

Denial paths are asserted on the rendered page text produced by the API guards, not by mocking the API.

## 3. Usability findings

These were found while reviewing the curated screenshots. They are recorded here separately; none were
silently redesigned in this increment.

### P4-UI-01 — Interest summary renders `[object Object]` (medium)

The Totals panel "Interest" line prints `total 0.00 · status COMPLETED · components [Object][Object]…`.
The engine summary contains structured component objects, while `api/openapi.yaml` types `interest` as a
flat map of decimal strings, so the web page string-interpolates nested objects.

- Impact: a reviewer cannot read the interest basis; the displayed value is wrong for a statutory-facing
  panel, and the contract and implementation disagree.
- Recommendation: decide the canonical shape of the interest summary (R4/R5/R10 — do not silently
  reconcile), update the OpenAPI schema and generated client, serialize deterministically, and add a
  contract test that rejects nested objects in a decimal map.
- Status: recorded; not changed in this increment.

### P4-UI-02 — Session bar shows "Sign in" for an MFA-unsatisfied session (low)

For the reviewer identity without a second factor, `/review/...` correctly shows the MFA refusal, but the
session bar renders the anonymous "Sign in" link because `/api/v1/auth/me` is also refused by the MFA
guard. A signed-in user is mislabelled as signed out.

- Recommendation: expose a non-MFA-guarded identity probe (or map the 403 to an "MFA required" state) so
  the bar can render "Signed in as REVIEWER · MFA not satisfied".
- Status: recorded; security behaviour itself is correct.

### P4-UI-03 — Document preview pane appears blank in headless screenshots (observation)

The PDF viewer area is empty in the captured image. Headless Chrome may not paint the embedded viewer.
Confirm in a headed browser before treating this as a defect; the extracted-fields panel and review
history render correctly regardless.

## 4. Security test observations

- CSRF double-submit is enforced end-to-end: the browser helper attaches the readable cookie, and a
  decision without it is refused with `CSRF token is missing or invalid`.
- MFA denial, RBAC permission denial, maker-checker self-approval denial and superseded-run 409 are all
  proven through the real HTTP stack.
- Sessions are cookie-only; no token is written to browser storage (`localStorage`/`sessionStorage`).
- The development IdP now permits allowlisted callback origins in `form-action`, which Chrome applies to
  the redirect target of the picker form; a regression test covers the header.
- The harness scales (does not disable) the in-process rate limiter via `RATE_LIMIT_MULTIPLIER=10` because
  each navigation probes the session; limiter behaviour itself remains unit-tested.
- Role-level MFA is not ADR-029 step-up; approval step-up remains unimplemented and unclaimed.

## 5. Limitations

- Docker, Redis, MinIO, a live ClamAV daemon and Keycloak are unavailable; the suite uses the signature
  scanner, filesystem storage, the in-process rate limiter and the development OIDC provider.
- Only the engineering test release (`ENGINE-TEST-NON-STATUTORY`) exists; every computation shown is
  explicitly not a tax result and no statutory rule or golden case was added.
- The PDF preview observation requires a headed-browser check before any conclusion.
