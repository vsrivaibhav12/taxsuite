# P4 browser verification and usability report

**Date:** 2026-11-22 (updated 2026-11-23)
**Scope:** Increment 1 — Playwright integration and browser testing of the P4 sign-in, document-review,
computation-review, approval and permission scenarios — plus the follow-up polish cycle for the three
findings recorded in section 3, the WF-001A increment 2 work dashboard and read-only case workspace,
the increment 3 taxpayer-profile API, the increment 4 new-case wizard, the increment 5 readiness
workspace and the Phase 2 editable preparation workspace (increments 1–6: basic information, salary
schedule with autosave, deductions and credits, engineering preview, elections and server-validated
elections). Synthetic data only; no client documents, PANs, credentials or portal automation were
involved.
**Runtime:** local loopback stack — embedded PostgreSQL `127.0.0.1:55432`, development OIDC provider
`127.0.0.1:4000`, built API `127.0.0.1:3001`, built web app `127.0.0.1:3000`.
**Command:** `pnpm test:e2e` (full build, migration, restricted-role bootstrap, synthetic seed, six
synthetic identities, browser suite, teardown).

## 1. Result

| Item | Result |
| --- | --- |
| Playwright tests | 40 tests: 39 passed, 1 headed-only skip in headless; `E2E_HEADED=1` passes all document-review and PDF-preview tests |
| Web unit tests | 92 passed (`interest-summary`, `session-state`, `workbench`, `readiness`, `wizard`, `wizard-schemas`, `income-schemas`, `salary-schemas`, `claim-schemas`, `election-schemas`, `preview`) |
| Browser | installed Chrome locally (headless and headed); Chromium in CI |
| Evidence | 31 curated screenshots in `docs/evidence/p4/`, re-taken only with `EVIDENCE_REFRESH=1` (otherwise written to the ignored `test-results/evidence-preview`); `08` requires `E2E_HEADED=1` |
| Test data isolation | each `pnpm test:e2e` run creates and drops its own `taxsuite_e2e_*` database; the shared development database is never written to |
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

## 3a. WF-001A increment 2 — work dashboard and read-only case workspace

The sign-in landing page is now a work dashboard rather than the scaffold page. It reads the
caller's own assignment-filtered cases and the open tax-period registry, and every case links to a
read-only workspace that assembles the existing read APIs.

Scenarios exercised in `e2e/07-workspace.spec.ts`:

- Preparer dashboard lists the seeded `DEV-0001` with the client name, Act label, status, due date
  and "Preparer" role, and the open `FY2025-26` / `TY2026-27` periods with their AY/TY labels
  (`09-work-dashboard.png`).
- Following the case link opens the read-only workspace with explicit empty states for documents,
  facts, reconciliation runs and calculation runs (`11-case-workspace-empty.png`).
- A prepared case shows the uploaded Form 16, confirmed facts, and both calculation runs marked
  "Not a tax result"; an "Open run" link reaches the computation-review screen and its
  `NOT A TAX RESULT` banner (`10-case-workspace.png`).
- A reviewer sees `DEV-0001` in the reviewer slot; switching to the preparer filter returns the
  empty state and switching back restores it, proving the server-side `assignedRole` filter.
- An auditor sees the open period registry but no assigned cases, and can still open the workspace
  because every read stays server-authorised by `case:read` / `document:read`.

The workspace and dashboard never write and never persist data in `localStorage` or
`sessionStorage`. Taxpayer facts are read from the API; no synthetic client data is embedded in the
client bundle.

## 3b. WF-001A increment 3 — taxpayer-profile API

This increment is backend-only; it adds no screen and no screenshot. `GET` and `PUT
/clients/{clientId}/taxpayer-profile` expose the existing `taxpayer_profiles` row, which is scoped to a
client and therefore stable across tax periods. The profile is deliberately not a tax fact: income,
deductions, credits and elections remain case-level and continue to use the existing income-item and
tax-input APIs, which already provide list/create/get/patch/delete with `version` ETags.

Contract and safety properties asserted by `apps/api/test/taxpayer-profile.integration.test.ts` against
PostgreSQL with RLS:

- The first read returns `recorded:false` with null/false/empty defaults and `ETag: "unrecorded"`; no
  profile value is invented.
- A client from another firm, or an unknown id, is a 404 for both read and write; a partner in the
  other firm can record their own client's profile but cannot read it back from firm A.
- The first write accepts `If-Match: "unrecorded"` (or `*`) and returns a strong timestamp ETag; a
  recorded profile accepts only the exact current token, so a stale editor gets 412 and a wildcard on
  an existing profile is rejected.
- `profileJson` rejects PAN-shaped values and identifier keys (`spousePan`, `aadhaarNumber`,
  `passportNo`) because the column is not field-encrypted; `verifiedAt`/`verifiedBy` are server-managed
  and rejected in the request body.
- Read-only and reviewer roles can read but not write; the maker-checker boundary is unchanged.

Limitations: profile verification (`verifiedAt`/`verifiedBy`) has no write endpoint yet, and no
UI consumes the profile until increment 4's wizard.

## 3c. WF-001A increment 4 — six-step new-case wizard

`/cases/new` is a six-step wizard (Client, Taxpayer profile, Tax period, Case setup, Income sources,
Review and create) reached from a "New tax case" action that only appears for roles allowed to
create cases. Steps that are not permitted show an explicit "Your role cannot create cases" screen
rather than a disabled form.

Scenarios exercised in `e2e/08-wizard.spec.ts`, all over synthetic data:

- Six steps forward: validation blocks an empty client and an unselected period; an existing client
  is searchable with masked PAN/email/mobile; profile save, period selection under the 2025 Act,
  reviewer assignment, Salary + House property categories, and an explicit create produce a Draft
  case that redirects to its workspace (`12`–`18`).
- Back/next keeps every selection: after skipping the profile, going Back shows the skip status and
  Continue restores the checked period (`FY2025-26` and `TY2026-27` are distinguished by exact
  period code, because development data can contain other open periods).
- Field validation: a length-valid but non-letter citizenship code is rejected with
  "Use the two-letter ISO country code, for example IN." and the step does not advance.
- Unsaved-changes warning: Cancel asks before discarding; dismiss keeps the wizard, accept leaves
  for the dashboard. The same guard covers the dashboard link, reload and tab close, and no wizard
  value is written to `localStorage` or `sessionStorage`.
- Stale profile: an external profile write invalidates the loaded ETag, Save shows the
  "changed in another session" message, and Reload discards local edits and shows the external
  value (`19`).
- New client: creating a client master in step 1 selects it, and a double-submitted Create case
  yields exactly one Draft case for that client and period.
- Self-review: a partner cannot assign themselves as reviewer (inline alert, step blocked);
  choosing Dev Reviewer advances. A reviewer account cannot open the wizard (`20`).

The income-source step is selection intent only: checking "Salary" or "House property" records a
category in React state and the review screen lists it, but the wizard creates no income item, no
amount and no confirmed tax fact. Persisting category intent would require inventing Money values,
so it waits for the income-entry screen. The wizard also never sets lifecycle status — the single
create call produces a Draft case — and never certifies facts.

Screenshots (the six-step wizard was deleted on 27 November 2026; these are the current `/cases/new` intake, which replaced it): `12-rapid-client.png`, `13-rapid-profile.png` (profile step for a new client), `16-rapid-setup.png`, `17-rapid-review.png` (review before creating), `18-rapid-created.png`, `19-rapid-stale-profile.png`, `20-rapid-role-denied.png`, `21-rapid-new-client.png`. The earlier wizard screenshots (`12-wizard-client.png` to `21-wizard-new-client.png`) were removed with it and remain in git history.

Limitations: server-side draft/resume is WF-001B, so abandoning the wizard loses the in-progress
selection after confirmation; the income-category selection is not persisted beyond creation; and
`GET /firm-members` exposes names and roles only, so assignment search across large firms is not
yet paginated.

## 3d. WF-001A increment 5 — readiness workspace and persisted case setup

`/cases/{caseId}` now leads with three independent readiness cards — Preparation progress, Tax-data
readiness and Approval readiness — each labelled Ready, Action required, Blocked or Not started. The
dimensions are computed separately: preparation counts completed workflow steps; tax data combines
snapshot requirements with recorded evidence, reconciliation outcomes and document processing; and
approval reflects the latest live computation run and its recorded decision. No dimension is derived
from document upload or case status alone, and no statutory deadline or mandatory document is
invented. A reviewer rejection is a genuine blocker, an unresolved reconciliation difference is a
warning, and plain missing work is "not started"; the missing-information panel lists every item
with its class and an Open link to the panel that resolves it.

Scenarios exercised in `e2e/07-workspace.spec.ts` over synthetic data:

- One prepared case carries an unresolved Form 16 TDS/credit difference, a reviewer rejection and
  unstarted preparation work. The cards separate the three dimensions (Approval blocked with the
  rejection note, tax data action-required with one warning and one not-started item) and the
  missing-information items carry the right class and dimension (`22`); the Open link lands on the
  Review decision panel, which shows the rejection and its note.
- Case setup persists typed categories: selecting Salary and House property saves with the current
  ETag, survives a reload with the preparation count and income table unchanged, and creates no
  income item, amount or confirmed fact (`23`).
- A stale save is refused: an external case-setup write invalidates the loaded ETag, Save shows
  that the setup changed since it was loaded, and Refresh workspace reloads the external selection
  before the next save succeeds (`24`).
- A case belonging to another firm renders the unavailable screen (no readiness, document or
  calculation regions) instead of another firm's data.

Limitations: selected categories are stored, but category-specific income entry, profile
verification and server-side draft/resume remain open (WF-001B); the readiness model reads only
existing APIs, so a rejected decision is surfaced from the run's approval history because the API's
`activeApproval` field reflects approvals only.

Screenshots: `22-readiness-blocked.png`, `23-case-setup-persisted.png`, `24-case-setup-stale.png`.

## 3e. Phase 2 — editable preparation workspace (increments 1–6)

`/cases/{caseId}` became an editable preparation surface with a section navigation and a persistent
tax-summary rail. The rail renders only the latest live run and never asserts a payable or refund
while interest is unverified. Every amount stays a decimal string, every write carries the record's
current ETag, and a stale record (412) or locked case (409) is reported instead of being retried
silently. Recording a value never confirms a fact; facts still change only on the facts screen.

Scenarios exercised in `e2e/07-workspace.spec.ts` over synthetic data:

- Basic information saves through the client-level taxpayer-profile form and the workspace keeps
  showing that no fact was confirmed (`26`).
- The salary head uses a structured per-employer schedule rather than the generic income editor.
  The form opens with exempt salary fixed at `0.00` and explanatory text, rejects `1,200.00` with a
  field-level decimal message, and records employer, gross salary, an optional professional-tax
  amount, a source document and a source reference; the row shows the provenance and survives a
  reload (`25`).
- The unsupported-component panel names what the schedule does not record — pay components,
  perquisites, relief under section 89, foreign-currency conversion and the standard
  deduction/professional-tax cap — instead of inventing inputs or statutory treatment.
- Salary edits autosave: changing the gross amount shows pending and then "All changes saved at
  version 2", the unlocked row updates immediately, and the value survives a reload after Close
  (`25-salary-autosave`).
- A deduction claim records provision code, claimed amount and evidence status, and a tax credit
  records type, claimed amount, deductor or bank and reference; no eligible, approved or matched
  amount is entered and no cap is computed, and saving either creates no confirmed fact (`27`).
- The engineering preview requires a reason before overriding snapshot blockers, labels the run
  `NOT A TAX RESULT` and keeps the unverified-interest note; the workspace never presents the
  preview as a payable or refund (`28`, `29`).
- Elections are recorded from the values the resolved release declares. Adding a duplicate
  `REGIME_PREFERENCE` shows "An election for REGIME_PREFERENCE already exists" in the form; editing
  the existing election through `If-Match` saves, the row updates and survives a reload (`30`).

Limitations: an autosaved salary edit is a recorded declaration, not a confirmed fact, so a preview
built from workspace data still needs the existing override reason or confirmed facts; the salary
schedule records one entry per employer and deliberately omits component-level detail the engine
does not model; unsupported heads (capital gains, PGBP, house property) remain out of scope; the
election form offers the release's declared values only, and statutory eligibility to exercise an
election is not decided in the workspace.

Screenshots: `25-salary-schedule-form.png`, `25-salary-autosave.png`, `26-basic-information.png`,
`27-deduction-and-credit-editors.png`, `28-preview-panel.png`, `29-preview-run-saved.png`,
`30-elections-editor.png`.

Increment 7 (Other Sources schedule): the schedule offers three separate categories, a masked account reference and manual-entry provenance. A malformed amount and a full account number are refused before any request; an invalid autosave edit is held back with a visible message. Evidence: `docs/evidence/p4/31-other-sources-schedule.png` and `31-other-sources-autosave.png`.

Increment 8 (Deduction schedule): the table separates Claimed, Evidence, Approved by reviewer and Allowed by approved rule (always "Not determined"); free-text provision codes are not offered, the provision is fixed after creation, and an evidence-status change autosaves. Evidence: `docs/evidence/p4/32-deduction-schedule-form.png` and `32-deduction-schedule-autosave.png`.

Increment 9 (Taxes paid schedule): TDS, TCS, advance tax and self-assessment tax with kind-specific labels, a real-calendar date check, a read-only Matched column and autosave. Evidence: `docs/evidence/p4/33-credit-schedule.png` and `33-credit-schedule-autosave.png`.

Increment 10 (preview integration): the panel lists the inputs by section before and after a run, groups outstanding items as missing, unconfirmed or rule gaps, links preparer-fixable items to their schedule, and states that earlier runs are preserved. Evidence: `docs/evidence/p4/34-preview-inputs-summary.png` and `34-preview-run-preserved.png`.

Increment 11 (hardening): the salary form records exemption claims as RECORD_ONLY / NOT_COMPUTED, a second employer and a recorded exemption each stop the preview with a blocker that links back to the salary schedule. Evidence: `docs/evidence/p4/35-salary-exemption-record-only.png`, `35-preview-blocked-exemption.png` and `35-preview-blocked-employers.png`.

Increment 13 (revision history): every schedule row has a History button that opens a read-only table of versions, actions, UTC times, actors, sources and previous → new values; the panel has no input fields and can be closed. Evidence: `docs/evidence/p4/36-salary-history.png`, `36-deduction-history.png` and `36-credit-history.png`.

Increments 15–17 (imports and reconciliation): the Imports and reconciliation section lets a preparer choose a source, upload a file and see at once whether it was read (with its SHA-256 and contract) or why it was not; import details show the format, layout status, retrieval metadata and unread fields; the compare button builds a queue grouped by category with a plain result (matched, difference, not entered, not in imports, possible duplicate, needs review), both amounts and the difference. A reviewer opens a decision form per item (accept, correct where one amount can be corrected, reject, escalate), must give a reason, and sees the outcome in the list; an auditor can read the queue but is refused with a clear message; entered values are visibly unchanged. Observations: the queue defaults to open items only, which hides a decided item immediately (a checkbox shows everything); a list refresh landing mid-click made the first browser run flaky, so the scenario now waits for each decision to finish; the layout status states plainly that the contracts are not official portal layouts. Evidence: `docs/evidence/p4/37-import-details.png`, `37-discrepancy-queue.png`, `37-decision-form.png` and `37-decisions-recorded.png`.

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
