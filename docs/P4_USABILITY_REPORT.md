# P4 browser verification and usability report

**Date:** 2026-11-22
**Scope:** Increment 1 — Playwright integration and browser testing of the P4 sign-in, document-review,
computation-review, approval and permission scenarios — plus the follow-up polish cycle for the three
findings recorded in section 3. Synthetic data only; no client documents, PANs,
credentials or portal automation were involved.
**Runtime:** local loopback stack — embedded PostgreSQL `127.0.0.1:55432`, development OIDC provider
`127.0.0.1:4000`, built API `127.0.0.1:3001`, built web app `127.0.0.1:3000`.
**Command:** `pnpm test:e2e` (full build, migration, restricted-role bootstrap, synthetic seed, six
synthetic identities, browser suite, teardown).

## 1. Result

| Item | Result |
| --- | --- |
| Playwright tests | 18 tests: 17 passed, 1 headed-only skip in headless; `E2E_HEADED=1` passes all three document-review tests |
| Web unit tests | 10 passed (`interest-summary`, `session-state`) |
| Browser | installed Chrome locally (headless and headed); Chromium in CI |
| Evidence | 8 curated screenshots in `docs/evidence/p4/`, re-taken on every headless run; `08` requires `E2E_HEADED=1` |
| Raw artefacts | traces and failure screenshots only under ignored `test-results/` |
| Secrets | storage states and stack logs stay under ignored `.dev/`; nothing committed |
| Command integration | `pnpm test:e2e` runs directly and inside `pnpm verify`; CI runs it after `pnpm build` |

## 2. Scenarios exercised through the browser

1. Sign-in with every synthetic role (preparer, reviewer, partner, administrator, auditor) and sign-out;
   the session bar shows the authenticated roles and MFA state.
2. Requested destination preserved through sign-in; provider-denied sign-in returns to `/sign-in` with a
   message and no session; an expired session redirects with the original `returnTo`.
3. Reviewer identity without a second factor is refused with the MFA message, cannot open document
   review, and the session bar shows the explicit MFA-required state instead of "Sign in".
4. A fact decision submitted without the CSRF cookie is rejected and the fact stays `PENDING`.
5. Accept, correct and reject extracted facts; review history shows decision, actor and reason.
6. Engineering computation review shows the `NOT A TAX RESULT` badge and banner, pinned provenance
   (snapshot, release, input and result hashes), totals including the structured interest summary, and
   a non-empty computation trace.
7. Approval controls are absent on a superseded run; the reviewer API call for a superseded run returns 409.
8. Maker-checker approval records an `ENGINEERING_ACKNOWLEDGEMENT` and exposes the active decision.
9. Permission boundaries: preparer, administrator and auditor cannot perform `package:approve`; the maker
   cannot decide on their own run; an auditor can read a document but cannot `fact:confirm`.

Denial paths are asserted on the rendered page text produced by the API guards, not by mocking the API.

## 3. Usability findings and polish results

The findings below were recorded after Increment 1 and resolved in the separate P4 polish cycle. None
was resolved by weakening a server-side rule.

### P4-UI-01 — Interest summary rendered `[object Object]` (medium) — resolved

The engine emitted a structured summary (`status`, optional `total`, `components[]`) while
`api/openapi.yaml` declared `interest` as a flat decimal map, so the review screen string-interpolated
nested objects.

- Contract: `InterestSummary` and `InterestComponent` schemas now match the engine domain, including
  the `COMPUTED_ZERO` versus `MISSING_RULE`/`MISSING_FACTS`/`NOT_COMPUTED` distinction. `total` is
  present only when interest was computed; an uncomputed summary omits it and is never shown as zero.
- Rendering: `apps/web/src/lib/interest-summary.ts` formats the summary and its components. Stored
  snapshots that predate the structured contract (decimal map) are labelled as historical values
  rather than coerced. Persisted runs and their output hashes are untouched.
- Tests: engine cases for computed zero, positive interest, partial computation, preview-only
  uncomputed interest and serialized omission of `total`; web cases for computed zero, positive,
  partial, not computed, missing rule, legacy map and malformed input.

### P4-UI-02 — Session bar showed "Sign in" for an MFA-unsatisfied session (low) — resolved

`/api/v1/auth/me` was refused by the MFA guard, so a signed-in reviewer without a second factor was
mislabelled as anonymous.

- Server: the identity probe is marked `@AllowPendingMfa()` and returns `mfaRequired` derived from the
  session roles. Every other endpoint still receives the 403 MFA refusal; an integration test proves
  `/clients` is refused for the same session.
- Client: the session bar now distinguishes authenticated-and-authorised from MFA-required and shows
  "MFA required — signed in as REVIEWER…" with the sign-out control, never the anonymous link.
- Tests: API integration for the pending-MFA probe and refusal; web unit cases for the three states;
  browser assertions in `e2e/01` and `e2e/06`.

### P4-UI-03 — Document preview pane appeared blank (observation) — resolved

The pane was blank in headless capture. A headed Chrome run proved this was **not** a headless
artefact: the content endpoint sent `Content-Disposition: attachment`, so Chrome downloaded the PDF
instead of embedding it, and the frame document stayed an empty HTML page.

- Fix: PDF content is now served `inline`; other media remain attachments. Content type, ETag and
  integrity hash behaviour are unchanged.
- Evidence: `E2E_HEADED=1` asserts the inline disposition and that Chrome's viewer frame reports
  `contentType: application/pdf`, then captures both pages in
  `docs/evidence/p4/08-pdf-preview-headed.png`.
- Tests: API integration asserts inline for PDFs and attachment for the JSON fixture; the headed
  browser check is skipped in headless runs.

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
- The PDF preview is verified in headed Chrome only; headless runs skip that capture because Chrome
  does not paint the PDF plugin there. Other media types remain downloads by design.
