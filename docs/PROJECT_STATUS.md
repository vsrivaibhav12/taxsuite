# SVMD TaxSuite — Project status

**Authoritative status document. Last verified: 2026-11-29 (`pnpm verify` passed: 1491 unit tests passed, 1 skipped; 138 browser tests passed, 1 skipped; 25 migrations; 137 API operations).**
Where this document conflicts with an older report, this document wins for current state.
Historical checkpoint reports remain in `docs/` as dated evidence and are not rewritten.

> **Direction reset 2026-11-27.** CA approval is no longer a precondition for building, computing or exporting; the owner verifies each module afterwards. Wherever this document says "pending CA approval", "CA-approved" or "Gate A/B/C", read it as "pending owner verification" and see `docs/DIRECTION_2026-11-27_BUILD_THEN_OWNER_VERIFY.md`, `docs/VERIFICATION_REGISTER.md` and `docs/ASSUMPTION_REGISTER.md`. Gates A, B and C are now non-blocking `UNVERIFIED` items. The AY 2026-27 statutory release `ACT1961.AY2026-27.R1` now exists in code (`packages/tax-engine/src/ay2026-27-release.ts`) and is owner-unverified; its assumptions are tracked in the Verification and Assumption registers.

## 0. Executive summary (one screen)

**What this is.** Internal CA-firm platform for Indian income-tax preparation and manual filing. Target
season: Tax Year 2026-27 (income FY 2026-27, Income-tax Act, 2025), ITR-1 first. AY 2026-27 remains
under the Income-tax Act, 1961; Finance Act 2026 s.2/Part I-A is the recorded AY 2026-27 annual-rate
source pending CA approval, with Finance Act 2025 retained as amendment provenance. The two frameworks
are never mixed.

**Where it stands.** The platform, document workflow, guided case workspace and computation pipeline are
built and runtime-verified against synthetic data and an engineering-test release. **No statutory tax
rule, rate, slab or expected result is approved, released or presented as verified.** The engine proves
arithmetic and traceability only.

**Current cycle work (C1–C3).**

- C1 — the applied tax regime now comes from the recorded election or the released default, never from
  the lower liability. Both regimes are still computed for comparison; FINAL blocks on a missing,
  conflicting, unknown or ineligible resolution; PREVIEW warns and proceeds with the default; every
  decision carries a `REGIME.ELECTION` trace.
- C2 — statutory interest is not validated functionality. When interest cannot be computed from an
  approved rule, gross liability, credits and payable/refund are **absent, never zero**; the contract,
  API and review screen all say so, and the CA specification (`docs/reviews/INTEREST_SPECIFICATION_FOR_CA_2026-11-22.md`)
  plus architecture review (`docs/reviews/INTEREST_ARCHITECTURE_REVIEW_2026-11-22.md`) are ready for review.
- C3 — source mapping corrected: Finance Act 2025 bytes are archived and are the AY 2026-27 rate source;
  Finance Act 2026 is a Tax Year 2026-27 source only; the 1961 Act, 1962 Rules and 2026 Rules are held as
  URLs only and cannot support a release.

**What blocks statutory computation.** No archived bytes for the consolidated 1961 Act, the 1962 Rules
chain, the 2026 Rules or Finance Act 2026; no CA-approved rule release; no CA-signed golden case. These
are external blockers, not engineering tasks.

**Open owner actions.** (1) Choose a private off-machine Git remote and confirm restore drill — deferred
by owner this cycle, so the repository remains local-only. (2) Approve the interest specification and
issue the provision-level mapping for Finance Act 2025. (3) Nominate the CA reviewer for the AY 2026-27
release.

## 1. Verified state

| Gate | Result (2026-11-22) |
| --- | --- |
| `pnpm build` | 15/15 tasks passed |
| `pnpm typecheck` | 24/24 tasks passed |
| `pnpm lint` | passed, no warnings |
| `pnpm format:check` | passed |
| `pnpm validate:rules` | passed (rule and release schemas; no rule files or releases present) |
| `pnpm validate:fixtures` | passed (1 golden slot `DRAFT`, 0 approved) |
| `pnpm validate:openapi` | passed (137 operations as of 29 November 2026) |
| `pnpm test:dev-auth` | 9/9 (production refusal, discovery/JWKS, token, denial, redirect allowlist, picker form-action policy, PKCE/state, replay, expiry) |
| `pnpm test:e2e` | 34 Playwright tests: 33 passed and the headed-only PDF check skipped in headless; `E2E_HEADED=1` runs all three document-review checks including the PDF capture; screenshots in `docs/evidence/p4/` |
| `pnpm test` with restricted roles, `CI=true` | 12 packages, 64 test files, 491 passed, 1 skipped |
| `pnpm verify` | passed end-to-end: embedded PostgreSQL → migrations `001`–`008` as migration role → restricted role bootstrap → every gate and DB integration suite as `taxsuite_app` / `taxsuite_worker` (re-run 2026-11-22 after the C1/C2 changes) |

Per-package tests: tax-engine 128, api 99, security 45, application 64, tax-rules 26, qa-fixtures 21
(+1 skipped), document-ingestion 18, database 15, validation 14, web 51, storage 7, worker 3.

Database facts (live PostgreSQL 16.15, `127.0.0.1:55432`): 41 tables, 32 with forced row-level
security, migrations `001_initial_schema` … `010_reconciliation_rejected_resolution` recorded in
`schema_migrations`.

The web review screens compile and are included in the production build. P4 Increment 1 adds a
Playwright suite that drives the built web app, built API and loopback OIDC provider in a real browser
(installed Chrome locally, Chromium in CI) over synthetic data. `docs/P4_USABILITY_REPORT.md` records
the 18 scenarios, the screenshot index and the polish results. The P4 polish cycle resolved all three
findings: interest now renders from a structured `InterestSummary` contract (with historical-value
fallback), an MFA-pending session shows an explicit MFA-required bar while every other endpoint stays
guarded, and the blank PDF pane was a real defect — the content endpoint sent
`Content-Disposition: attachment`, which Chrome refuses to embed; PDFs are now served `inline` and the
headed Chrome check renders both pages.

WF-001A increment 1 adds the backend foundation for the guided case workflow: a read-only
`GET /tax-periods` registry filtered by law framework and open-for-new-cases; own-assignment filtering
on `GET /tax-cases` (`assignedTo=me` with `assignedRole=preparer|reviewer|either`) with preparer,
reviewer and due-date fields now published on the case response; and
`GET /tax-cases/{caseId}/reconciliations`, which lists stored reconciliation run summaries newest first
without recomputing them. No statutory computation, wizard UI or schema change is involved.

WF-001A increment 2 builds the browser workbench on those endpoints. `/` is now a work dashboard:
the caller's own assigned cases with the preparer/reviewer filter, client names, status, due date,
role and links, plus the open tax-period registry with Act/AY/TY labels. `/cases/{caseId}` is a
read-only workspace that assembles case metadata, documents, recorded facts, reconciliation
summaries and calculation runs, linking each document to review and each run to computation review.
Case responses now publish the optional firm `caseReference`. The screens use the generated
API-client types, perform no writes and keep no sensitive data in browser storage; RBAC, RLS and
the existing approval and filing boundaries are unchanged. Browser evidence is in
`docs/evidence/p4/09`–`11`.

WF-001A increment 3 adds the client-level taxpayer profile as separate reference data. It is
`GET`/`PUT /clients/{clientId}/taxpayer-profile`, backed by the existing RLS-protected
`taxpayer_profiles` table through the client's firm. The profile carries identity category, a default
residential status, citizenship and passport country, a representative-assessee flag and a bounded
`profileJson`; it never feeds a computation, and period-specific income, deductions, credits and
elections stay on the case as income items and other tax inputs. Reads always return an ETag
(`unrecorded` before the first write); writes are full replacements guarded by If-Match, so a stale
edit is rejected with 412 instead of overwriting another preparer's values. `verifiedAt`/`verifiedBy`
are read-only, and `profileJson` rejects PAN-, Aadhaar- and passport-style identifiers because it is
stored without field-level encryption. The existing case-scoped income-item CRUD already provides the
income-source surface (list/create/get/patch/delete with `version` ETags); no statutory rule or
schema change is involved.

WF-001A increment 4 added the six-step new-case wizard (since replaced by the one-screen `/cases/new`, see the 27 November 2026 consolidation below), reachable from the dashboard
for preparer, partner and administrator roles. One new read-only operation, `GET /firm-members`
(82 total), publishes the caller firm's active memberships as display name and role only — no email,
credentials or identity numbers — so the wizard can offer valid preparer and reviewer assignments
without a browser-supplied firm id. The wizard walks client (search existing masters with masked
identifiers, or create one through the existing client API with duplicate-identity conflicts shown),
taxpayer profile (client-level reference data, ETag/If-Match with a visible stale-edit recovery path,
skippable, never self-certified), tax period (open periods only, grouped by Act with AY 2026-27 and
TY 2026-27 kept distinct, no invented deadlines), case setup (purpose, server-constrained
preparer/reviewer selects, self-review blocked inline and by the server, status never set), income
sources (existing income categories as selection intent only — no income item, amount or fact is
invented), and review/create (explicit confirmation, one Draft case, then navigation to its
workspace). All state stays in React memory; `localStorage` and `sessionStorage` are untouched, and
an unsaved-changes guard covers Cancel, the dashboard link, reload and close. Browser evidence is
`docs/evidence/p4/12`–`21`. WF-001A stays In Progress: server-side draft/resume is WF-001B.

WF-001A increment 5 turns `/cases/{caseId}` into a readiness workspace on the existing read-only
APIs. Three dimensions are assessed independently: preparation (seven workflow steps), tax data
(snapshot requirements plus recorded evidence, reconciliations and document processing) and approval
(the latest live computation run and its decision). Readiness is never inferred from document upload
or case status; a reviewer rejection is reported as a genuine blocker even for engineering output,
and a warning (for example an unresolved reconciliation difference) is kept distinct from a genuine
blocker and from work that has not started. A missing-information panel lists each item with its
class and a link to the panel that resolves it, without inventing statutory deadlines or mandatory
documents. The income-category choice is persisted as typed case setup (`PUT /tax-cases/{caseId}/case-setup`, `schemaVersion` 1, If-Match guarded) separately from amounts,
income items and facts; the workspace and wizard both consume it. Wizard and profile forms now use
React Hook Form with Zod resolvers, and cross-step wizard state moved to a Zustand store in memory;
neither uses `localStorage` or `sessionStorage`. Browser evidence is `docs/evidence/p4/22`–`24`; the
E2E orchestrator now creates and drops a disposable per-run database instead of writing to the
shared development database. WF-001A stays In Progress: server-side draft/resume is WF-001B, and
taxpayer-profile verification and further missing-information refinements remain. A revised
preparer-workspace design covering all eight tax-data sections is proposed in
`docs/WF001A_PREPARER_WORKSPACE_DESIGN_2026-11-22.md`; its first implementation increment is
described next.

Phase 2 increment 1 (23 November 2026) makes the workspace an editable preparation surface for
basic information, salary and other income. The page now has a section navigation and a persistent
tax-summary rail that renders only the latest live run and never asserts a payable or refund while
interest is unverified. Basic information uses the shared client-level taxpayer-profile form
(React Hook Form, Zod, If-Match, preserved extra fields). Salary and other income use one editor per
head with add/edit/remove against `POST`/`PATCH`/`DELETE /tax-cases/{caseId}/income-items`;
amounts stay decimal strings, the source reference is recorded, an emptied note is cleared with an
explicit null, and a stale record returns 412 while a locked case returns 409. Saving any of these
values is not a confirmation: facts still become confirmed only in the facts screen, house property
is a disabled notice, and deductions, credits and elections remain read-only until increment 2.
Eight web unit tests cover the income schema and payload/patch builders; two browser tests cover
salary entry with provenance and profile saving; evidence is `docs/evidence/p4/25`–`26`. `pnpm build`
(15 tasks) and `pnpm test:e2e` (35 passed, 1 headed-only test skipped) were run for this increment.

Phase 2 increment 2 (23 November 2026) makes deduction claims and taxes paid editable in the same
workspace. Both sections now add/edit/remove through `POST`/`PATCH`/`DELETE /tax-cases/{caseId}/deductions`
and `/tax-credits` with per-record If-Match, decimal-string amounts, a recorded source reference and
the same 412 stale / 409 locked handling. The deduction form records the provision code, claimed
amount and evidence status only; eligible and approved amounts are never entered, and no cap or
eligibility is computed. The credit form records the type, claimed amount, deductor or bank, challan
or certificate reference and optional payment date; a matched amount is never entered. The
merge-patch contract omits `provisionCode` and `creditType`, so those values are fixed after creation
and the form says so. The API's provision-code format requires a leading letter, so a statutory
label such as 80C must be recorded as a code like `SEC_80C`; this is recorded as an open decision
until rule metadata exposes released codes. Ten web unit tests cover both schemas and payload/patch
builders; a browser test adds a synthetic claim and credit, confirms both persist and that no fact is
created or confirmed; evidence is `docs/evidence/p4/27`. Elections stay read-only: writing an election
needs the release/election metadata endpoint in design decision D1, and the case's `selectedRegimeCode`
is displayed rather than written (D2). `pnpm build` (15 tasks) and `pnpm test:e2e` (36 passed, 1
headed-only test skipped) were run for this increment.

Phase 3 increment 3 (23 November 2026) connects the workspace to an engineering preview without
adding a new computation path. `GET /rule-releases?framework=` exposes read-only release identity
plus election definitions only (design decision D1): code, kind, framework, effective range,
statutory flag and the `REGIME_PREFERENCE` values the release resolves; rule parameters, parameter
sources and hashes are never returned, and the endpoint returns no release when the engineering
release is disabled or covers another framework. The Calculation runs section gains a preview panel
that resolves the release for the case framework, shows snapshot requirements with blockers and
warnings, requires a written reason (10–1000 characters) before overriding an incomplete snapshot,
then creates an input snapshot and a `PREVIEW` run through the existing endpoints. The success state
states the run is not a tax result and links to the existing run view, which already renders the
`NOT A TAX RESULT` badge, the release identity and the "not asserted: interest unverified" note; no
regime is chosen by comparing calculated tax. Three integration tests cover release listing, the
empty other-framework result and the authentication requirement; four web unit tests cover the
override-reason rule; one browser test drives prepare → reason → create → open run and evidence is
`docs/evidence/p4/28`–`29`. `pnpm build` (15 tasks), `pnpm test:e2e` (37 passed, 1 headed-only test
skipped) and `pnpm verify` passed. Elections editing follows in increment 4.

Phase 2 increment 4 (23 November 2026) makes elections editable through the existing
`POST`/`PATCH`/`DELETE /tax-cases/{caseId}/elections` API. The form offers only the election codes
and value suggestions the resolved release declares (a datalist, so a value is typed or picked, never
invented), records the optional effective-from date and a source reference, and uses per-record
If-Match with the same 412/409 messages. The election code is fixed once recorded because the
merge-patch contract does not accept it. Recording an election declares it: it creates no fact and
the regime applied to a run is still resolved from the release instructions, not from comparing tax;
the case's `selectedRegimeCode` is shown read-only as display-only (D2). When the server resolves no
release for the framework, the editor disables adding rather than guessing a value. Five web unit
tests cover the election schema and payload/patch builders; a browser test records
`REGIME_PREFERENCE` = `NEW_REGIME` with a synthetic reference, proves it persists and that no fact is
created; evidence is `docs/evidence/p4/30`. `pnpm build` (15 tasks) and `pnpm verify` (38 browser
tests passed, 1 headed-only test skipped) passed for this increment.

Phase 2 increment 5 (23 November 2026, design decision D7) makes election values server-validated
instead of client-trusted. The server resolves the election definitions from the release that covers
the case framework and period (the same `listReleases` contract the engine uses) and rejects an
undefined election code, a value the definition does not declare, a non-text value, a date outside the
release/case window or a reversed range as 422 field errors; a case whose framework has no covering
release accepts no election at all. One active election per election code is enforced in the service
and by migration `009_election_uniqueness` (unique index on client, tax period, code); a duplicate
submission is rejected rather than creating a second row. `If-Match` and `tax_input_revisions` are
unchanged, and a stale election `PATCH` now correctly returns 412 instead of reporting a successful
update that matched no row. The browser suite exposed a related defect: the API's default JSON parser ignored
`application/merge-patch+json`, so every in-workspace `PATCH` (income items, claims, credits, elections)
failed with a generic 422. The API now parses that media type, and the election integration test sends it.
The browser election test now proves the duplicate rejection in the add form, then updates the existing
election through `If-Match` and sees it survive a reload. Statutory entitlement to exercise an election is
still decided only by the engine/legal layer. Twelve validator unit tests, six API integration tests, one
database integration test, the browser test and the regenerated OpenAPI client cover this increment;
`pnpm verify` passed, including 38 browser tests (one headed-only test skipped).

Phase 2 increment 6 (23 November 2026, design decision D8) replaces the generic income editor for
the salary head with a structured salary schedule. The row model is one entry per employer: employer
name, gross salary, an optional recorded professional-tax amount, the source document and a source
reference. Exempt salary is fixed at zero because the current model has no salary-exemption field,
and a non-zero amount would make the preview raise a blocker instead of guessing; pay components,
perquisites, relief under section 89, foreign-currency conversion and the standard
deduction/professional-tax cap are not offered, and the schedule says so in a dedicated
"Salary components not recorded in this schedule" panel rather than inventing inputs. An entry
without a source document is labelled a manual entry. Edits autosave through the existing versioned
`PATCH`: a change waits about 800 ms after the last keystroke, the client sends only the changed
fields computed from the last saved values with the item's current `If-Match`, saves are serialised
so they cannot race, and the form shows pending, saving, saved-at-version, invalid-field and
412 stale / 409 locked states; the browser asks for confirmation if the page is left with an
unsaved change. Creation remains an explicit `POST`. Fourteen schema/patch unit tests and two
browser tests (structured entry with provenance, autosaved edit surviving a reload) cover this
increment; evidence is `docs/evidence/p4/25-salary-schedule-form.png` and
`25-salary-autosave.png`. Web typecheck and 92 unit tests passed, and `pnpm verify` passed at the
salary milestone, including 39 browser tests (one headed-only test skipped) and every restricted-role
gate; the usability report records the editable workspace in section 3e.

Phase 2 increment 7 (23 November 2026) replaces the generic other-income editor with a structured Other Sources schedule: one entry per bank, institution or payer in three distinct categories — savings account interest, fixed deposit interest and dividends. Each category maps to the subhead the engine reads (`other-sources.ts`): savings interest is stored as `BANK_INTEREST`, the only subhead the engine adds to its bank-interest component (the 80TTA base in the synthetic release); fixed deposit interest (`FIXED_DEPOSIT_INTEREST`) and dividends (`DIVIDEND`) are passed unchanged as other-source income and are not added to that component. Whether fixed deposit interest belongs in any deduction base is recorded as a CA question; no treatment is asserted. Amounts are decimal strings, exempt amount is fixed at 0.00, the optional account reference must be masked, provenance defaults to `Manual entry`, and edits autosave through a shared `useItemAutosave` hook (800 ms debounce, changed fields only, per-record If-Match, 412/409 states). Seventeen web unit tests, three API integration tests (categories, stale 412 with revision audit, PREVIEW trace totals) and two browser tests cover the increment; evidence is `docs/evidence/p4/31-*`. `pnpm test:e2e` passed 41 tests (one headed-only test skipped). That run used Node 20.20.1, which the repository does not support; it is not supported-runtime acceptance (see "Runtime verification" below).

Phase 2 increment 8 (23 November 2026) replaces the deduction editor with a Deduction schedule built on a controlled catalogue (`packages/domain/src/deduction-codes.ts`): a stable internal identifier such as `SEC_80C`, a friendly label such as `80C` and the engine code a release uses. The catalogue holds identifiers only — no cap, rate or eligibility — and its presence is not evidence that a deduction is available. The audit found that the engine normalised `SEC_80C` to `SEC80C`, which never matched a release code `80C`; the engine now resolves catalogue identifiers through the catalogue and keeps the earlier normalisation for anything else, so stored claims behave as before. The API refuses a new claim whose code is outside the catalogue (`UNKNOWN_PROVISION_CODE`). The schedule keeps four things apart: amount claimed, evidence status, approved amount (recorded by a reviewer, read-only here) and the amount allowed by an approved rule, which is shown as not determined because no statutory release exists. Edits autosave with If-Match through the shared hook; the revision history is written server-side but there is no endpoint that reads it, so the workspace does not display it. Tests: 4 catalogue and 2 engine mapping tests, 9 web schema tests, 1 API integration test (free text refused, SEC_80C reaches the engine trace as 80C) and 1 browser test; evidence `docs/evidence/p4/32-*`. `pnpm test:e2e` passed 42 tests (one headed-only skipped).

Phase 2 increment 9 (23 November 2026) replaces the tax-credit editor with a Taxes paid schedule for the four agreed kinds — TDS, TCS, advance tax and self-assessment tax. Each entry keeps the deductor, collector or bank, the amount claimed, an optional calendar-validated date, the certificate or challan reference, a source document and a source reference (default `Manual entry`), with kind-specific labels only. The matched amount is shown read-only and is never entered, so a later reconciliation against Form 16, Form 26AS or AIS (REC-002, not built here) can set it without changing any recorded field. Foreign tax credit and other credits are not offered for new entries; existing entries stay visible. Edits autosave through the shared hook with If-Match. The superseded generic claim and income editors and the unused income schema were removed. Tests: 13 web schema tests, 1 API integration test (four kinds, 422, If-Match 412, revision count) and 1 browser test; evidence `docs/evidence/p4/33-*`. `pnpm test:e2e` passed 43 tests (one headed-only skipped); API 113 and web 138 tests passed.

Phase 3 increment 10 (23 November 2026) improves the engineering preview without a new computation path. The preview panel now shows, before a run, a section-by-section table of the inputs the next preview would freeze (salary, other sources, deduction claims, taxes paid, elections, confirmed facts: entry counts, recorded totals summed in integer paise, detail and the number of entries without a source document or evidence) and, after a run, the same table read from the frozen snapshot payload — what that run actually used. Empty sections are reported as empty, never as nil. Snapshot requirements and run issues are grouped as missing information, unconfirmed information, other, and rule or release gaps (which are not preparer data and have no link); each preparer-fixable item links to the schedule that resolves it. Earlier runs are preserved: an API integration test proves that after a salary edit through If-Match a fresh snapshot has a different hash, the new run is sequence + 1 with a different total income, and the earlier run is still retrievable with its original output hash, snapshot hash and total income and is marked superseded by the new run, while replaying the old snapshot returns the old run. Still enforced: ENGINE-TEST-NON-STATUTORY only, NOT A TAX RESULT, the mandatory incomplete-snapshot override reason, the unverified-interest warning with no implied zero interest, and no final payable or refund presentation. Tests: 16 web unit tests for links and summaries, 1 API integration test and 1 browser test (edit, autosave, new summary, new run, superseded earlier run); evidence `docs/evidence/p4/34-*`. `pnpm test:e2e` passed 44 tests (one headed-only skipped); API 114 and web 150 tests passed.

Phase 3 increment 11 (23 November 2026) hardens three inputs the engine cannot support, so none is ignored or approximated silently. (1) Salary exemptions: the salary schedule can record typed exemption claims on a salary item (`details.exemptionClaims`: label, claimed amount, source reference, `treatment: RECORD_ONLY`, `computation: NOT_COMPUTED`); the item's exempt amount stays 0.00, so taxable salary is unchanged, and a non-zero claim raises the blocker `SALARY_EXEMPTION_CLAIM_RECORD_ONLY` in preview as well as final mode, so the run fails visibly instead of producing a misleading figure; a malformed claim or one not marked record-only is also a blocker. (2) Multiple employers: the engine summed employer items and warned; it now raises the blocker `MULTIPLE_EMPLOYERS_UNSUPPORTED` because no approved rule defines aggregation, while two entries naming the same employer remain one employer; the salary schedule says so. (3) Loss balances: the `loss_balances` table (keyed by client and period) can hold rows although the loss endpoints are unimplemented, and the snapshot assembler used to pass `losses: []`. Snapshots now carry `lossBalances`, the requirements check raises the warning `LOSS_BALANCES_UNSUPPORTED`, the engine input is built from the snapshot, and the existing `LOSSES_UNSUPPORTED` blocker stops the run; snapshots frozen before this change carry no loss field and are read as having none. The preview summary gains a Loss balances row. Tests: 7 engine tests, 5 web schema tests, 3 API integration tests (two employers, record-only claim, loss row inserted by SQL, snapshot payload and FAILED run) and 2 browser tests; evidence `docs/evidence/p4/35-*`. `pnpm test:e2e` passed 46 tests (one headed-only skipped); API 117, application 76, engine 138 and web 157 tests passed.

Phase 3 increment 12 (23 November 2026) adds boundary and property tests on synthetic parameters only (`packages/tax-engine/src/computation/boundaries.spec.ts`, `packages/application/src/election-engine-consistency.spec.ts`): 1,500 deterministic pseudo-random amounts across increments of 1, 10 and 100 for every rounding mode (idempotence, nearest-increment distance, direction bounds, exact half cases, no float loss), tax-plus-surcharge continuity and monotonicity one paisa either side of each threshold, effective-date edges (first and last day, day before and after, open end, leap day, and the parameter reader blocking outside the range), and a check that the election validator and the engine resolve the same release definition (every declared value maps to the regime the engine applies; an undeclared value is refused by the validator and falls back to the default with a warning in the engine). The surcharge tests found a defect in the mechanism, not in any rate: marginal relief at the second and later thresholds was anchored to the bare tax at the threshold rather than to the tax plus the surcharge payable there, so the total fell by about 281,000 at the second synthetic threshold and income just above it was under-charged. `computeSurcharge` now anchors each threshold to the total payable at that threshold under the band below it, recursively; the first-threshold behaviour and every earlier test are unchanged. This is a mechanism correction on the synthetic release and still needs CA confirmation of the relief rule before any statutory release relies on it. 12 engine and 4 application tests were added; no browser change. The full `pnpm verify` pipeline passed at this milestone on Node 20.20.1, an unsupported runtime and therefore not acceptance (the supported-runtime result is recorded under "Runtime verification"): restricted-role migrations 001–009, every gate, 655 unit and integration tests passed with 1 skipped, and 46 browser tests passed with the headed-only PDF check skipped.

Runtime verification (supported runtime, 23 November 2026; the counts in this paragraph were re-recorded after the imports and reconciliation work — the first run below is the 655-test baseline). The repository declares `engines.node >=22.12.0` and `packageManager pnpm@12.21.0`. Earlier cycles were verified on Node 20.20.1, which is below the floor and is not accepted as verification. The complete `pnpm verify` was re-run on Node 26.13.0 with pnpm 12.21.0 (embedded PostgreSQL 16.15, Windows 11): migrations 001–009 as the migration role, restricted-role bootstrap, every gate, then 655 unit and integration tests passed with 1 skipped (api 117, application 80, database 16, document-ingestion 18, qa-fixtures 21 with 1 skipped, security 45, storage 7, tax-engine 151, tax-rules 26, validation 14, web 157, worker 3) and 46 browser tests passed with the headed-only PDF check skipped. The identical counts show no runtime-specific defect surfaced between Node 20 and Node 26. Latest full run (after the imports work, Node 26.13.0, pnpm 12.21.0, migrations 001–010): 756 unit and integration tests passed with 1 skipped (api 131, application 101, database 16, document-ingestion 56, qa-fixtures 21 with 1 skipped, security 45, storage 7, tax-engine 151, tax-rules 26, validation 14, web 185, worker 3) and 53 browser tests passed with the headed-only PDF check skipped. Not verified: the declared floor 22.12.0, Node 22 and Node 24 on this machine (only 20.20.1, 25.6.1 and 26.13.0 are installed), Linux, and the new CI matrix, which has not run on a hosted runner. Enforcement added: `pnpm install` now fails on an unsupported Node (`engineStrict` in `pnpm-workspace.yaml`, `engine-strict` in `.npmrc`, `engines.pnpm`), every entry script (`verify`, `test:e2e`, `db:dev:*`, `dev:auth*`, `db:dev:bootstrap`) stops with a clear message below the floor, `pnpm check:node` prints the active versions, `scripts/lib/node-support.test.mjs` tests the comparison and runs in `pnpm test:dev-auth`, `.nvmrc` pins 24, and the CI workflow runs a Node 22.12.0 and 24 matrix with an explicit check step. Demonstrated here: Node 20.20.1 is rejected by `pnpm install` and by `scripts/check-node.mjs` (exit 1); Node 26.13.0 is accepted.

Phase 4 increment 13 (23 November 2026) exposes the existing append-only revision history, read-only, for salary and other-source income items, deduction claims and tax credits. `GET /tax-cases/{caseId}/input-revisions?entityType=&entityId=` (operation 85) returns one record's revisions newest first with the acting user (id and name), UTC time, the resulting version (the last version for a delete), source reference and linked document, and the list of fields whose value changed with previous and new values; housekeeping columns (version, created and updated times) are not shown as changes and any field whose name contains `fingerprint` is never returned. It requires `audit:read` (held by every role, so a read-only user can inspect history), is limited to the caller's firm through the case lookup and row-level security (another firm receives 404), accepts only the three entity types (422 otherwise), and has no write method. The application database role still cannot update or delete revision rows, which an integration test asserts. Each schedule row has a History button that opens a read-only table (version, action, when, who, source, previous → new); the panel has no inputs. Revisions already existed and were not modified, so the history of records created before this change is shown as recorded. Tests: 6 API integration tests, 2 web unit tests and 1 browser test across salary, other sources, deductions and tax credits; evidence `docs/evidence/p4/36-*`. Under Node 26.13.0: API 123, web 159 tests and 47 browser tests passed (one headed-only skipped); the OpenAPI document validates and the generated client matches.

Phase 4 increment 14 (23 November 2026) consolidates schedule autosave into one mechanism. The salary form carried its own copy of the debounce, If-Match, queueing and unload-warning logic while the other schedules used a second implementation; both are replaced by `apps/web/src/lib/autosave-controller.ts` (framework-independent) bound to React by `use-item-autosave.ts`, which all four schedules now use. Financial semantics are unchanged: the same changed-fields-only merge-patch bodies, the same `If-Match: "<version>"`, the same decimal strings, and the one-time reset of a legacy salary exempt amount. Behaviour that is now defined and tested rather than incidental: a 412 stops the controller, which then sends nothing further until the record is reloaded and rebased (previously further typing re-sent against the stale version); closing an editor waits for a request in flight and then sends anything still unsaved (previously a change made during a save could be dropped); disposing the controller on unmount cancels the timer and ignores any response still in flight, so a closed form never updates state or the parent; a response that arrives after a rebase is ignored, including a late 412; a failed save keeps its baseline so a retry resends the same fields; and several records have independent timers, versions and failures. 18 controller unit tests cover debounce, ETag advance, serialisation, 412 recovery, 409, server and network failure with retry, invalid values, unmount and in-flight disposal, settle, stale responses, multiple instances and the forced patch. Under Node 26.13.0: web 177 tests and 47 browser tests passed (one headed-only skipped); the existing browser scenarios for salary autosave, other sources, deductions and tax credits pass unchanged.

Phase 5 increments 15–17 (23 November 2026) add taxpayer data imports (IMP-001, In Progress) and import reconciliation with a reviewer queue (REC-002, In Progress). **Formats:** the department confirms AIS downloads as PDF, JSON and CSV, Form 26AS (the Annual Tax Statement, Form 168, from Tax Year 2026-27) as HTML, PDF, Excel and text with no JSON export, and prefill as JSON, but no record layout for any of them was found; `docs/IMPORT_SOURCE_FORMATS_2026-11-23.md` records what was and was not verified. The three adapters (`prefill.json`, `ais.json`, `form26as.csv`, registered in the production extraction factory) therefore read versioned TaxSuite import contracts (`taxsuite.prefill.v1`, `taxsuite.ais.v1`, `taxsuite.form26as.v1`), reject any other contract or version with a visible failure and no facts, and are labelled `TAXSUITE_CONTRACT_NOT_OFFICIAL_LAYOUT`; a raw portal download is not read until a CA-reviewed mapping from a client-authorised sample exists, and Form 26AS is read from CSV only. **Preserved:** the original file unmodified with its SHA-256; an `IMPORT.SOURCE` fact with contract, format version, spec status, origin, retrieval date, assessment year, file hash, record count and the pointers (never the values) of fields outside the contract; append-only extraction runs as the import-run history; one proposal per record with its file position and source record id as provenance; reported, processed and derived AIS amounts as separate fields. PAN-shaped values are rejected and no PAN, date of birth or address is read. Record facts carry a content-hash code suffix so that distinct records can all be confirmed while an identical record shares one code. **Reconciliation** (`POST …/reconciliations` type `IMPORTS_VS_ENTERED`, pure matcher in `import-reconciliation.ts`): salary entered vs Form 16 vs AIS; savings and fixed deposit interest vs AIS; TDS across entered credits, Form 16, AIS and Form 26AS with each credit counted once (an AIS and a Form 26AS record for the same credit merge into one comparison, identical entries within one source are flagged `POSSIBLE_DUPLICATE`, and the summary reports the imported sum before and after overlap); taxpayer prefill vs client and case. Amounts must agree to the paisa, no tolerance is applied, entered data is never changed, and nothing is questioned for a source that was not imported. **Reviewer queue:** `POST …/items/{itemId}/decision` (`fact:confirm`, so reviewers can use it; If-Match; mandatory note) offers accept, correct (only where one imported record carries the single amount), reject and escalate. Accept, correct and reject review the imported proposals through the ordinary extracted-fact review, so accepting confirms them as tax facts (a possible duplicate keeps one record and rejects the repeats); escalate leaves them proposed and the item can be decided later; a matched or already decided item cannot be decided; every decision is written to the revision and audit history; migration `010_reconciliation_rejected_resolution` adds the `REJECTED` outcome. The workspace has an Imports and reconciliation section: upload with client-side hash, import details (contract, version, layout status, retrieval, hash, unread fields), run history, a compare button and the queue with category grouping, open-only filter and per-item decision forms. **Limits:** only synthetic data was used and no real portal download was available; matching by deductor name and amount is a deterministic rule, not CA-reviewed; entered credits carry no TAN so entered credits are paired by deductor name and amount, and an amount-only candidate is flagged for review, never matched (changed 23 November 2026); the confirmed AIS and Form 26AS facts for one credit are separate facts (the reconciliation item records the grouping); imports do not populate the schedules. **Tests:** 56 ingestion tests (24 new), 21 matcher tests, 8 web helper tests, 8 API integration tests covering upload, hash, extraction, unreadable files, reconciliation, every decision, permissions, firm isolation and audit, and 7 browser tests including an auditor refusal and unchanged entered values; evidence `docs/evidence/p4/37-*`. OpenAPI now has 86 operations.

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

### Development authentication (P4 Increment 0)

- `scripts/lib/dev-idp.mjs` is a loopback-only OIDC provider: production refusal, exact redirect
  allowlist (no redirect on mismatch), PKCE S256 only, one-time 60-second codes, bounded state/code
  stores, nonce/issuer/audience/expiry verification against an ephemeral RS256 key, an account
  picker with explicit deny, and a `form-action` policy that permits the allowlisted client callback
  origins. Nine regression tests run in `pnpm verify` and CI.
- `scripts/dev-seed.mjs` refuses production and non-loopback databases, requires
  `DEV_SEED_ALLOW=true`, and idempotently creates the synthetic firm, five accounts, `FY2025-26`
  (Act 1961) and `TY2026-27` (Act 2025), one client and one draft case. No PAN or real data.
- `scripts/dev-auth.mjs` starts embedded PostgreSQL, migrates, bootstraps, seeds, rebuilds the API
  and starts IdP/API/web. A recorded PID is only trusted (or killed) when its command line matches
  the service, and an occupied port is refused rather than cleared.
- Verified over HTTP on 2026-11-22 through the web proxy: reviewer sign-in sets session/CSRF
  cookies and `/auth/me` returns `REVIEWER` with `mfaSatisfied: true`; the no-MFA reviewer gets 403;
  logout without `x-csrf-token` gets 403 and with it revokes the session. `docs/DEV_AUTH.md` records
  the commands and limitations.
- The API dev workflow now runs `tsc` output (`tsc && node dist/main.js`) because `tsx` cannot emit
  the decorator metadata Nest DI uses. ADR-029 fresh step-up remains pending and is not implemented.

### Local version control (P0-05)

- Git repository initialised with a clean baseline commit and tag `taxsuite-wave1.5-baseline`.
- `.gitignore` excludes `node_modules/`, build output, `.turbo/`, `coverage/`, `.dev/`, `var/`,
  logs and all `.env*` files except `.env.example`. No uploaded client documents, embedded database
  files or golden cases are tracked. `packages/qa-fixtures/cases` contains `.gitkeep` and the
  reserved `GOLD-AY2026-ITR-1-001` slot (manifest `DRAFT`, no documents, no expected values).

### Wave 2 — tax engine (started 2026-11-21)

Wave 2A release infrastructure (code and gates verified; no statutory release exists yet):

- Rule metadata contract extended with the `IMPLEMENTED` state; `APPROVED` remains the only state a
  release can compute from (alongside `RELEASED`). Authoring template:
  `knowledge-base/11_AI_Operating_Instructions/RULE_METADATA_TEMPLATE.yml`.
- Release envelope `packages/tax-rules/src/rule-release.schema.json` with
  `releases/<release_code>.yml`, template `packages/tax-rules/RELEASE_TEMPLATE.yml`, documented
  lifecycle in `docs/WAVE2_RULE_RELEASES.md`. Every parameter carries a legal provision, source id
  and effective dates; `DECIMAL` values must be strings.
- `pnpm validate:rules` validates rules and releases, checks archived-source SHA-256 values,
  rule/release hash locks (immutability, no RELEASED → DRAFT), and requires CA_REVIEWER `RELEASE`
  approval plus a CA-approved golden fixture for a released bundle.
- `compareReleases()` reports parameter and source changes with `requiresCaReview`;
  `toRuleBundle()` / `toEffectiveRelease()` / `sourceManifestHash()` connect a release to the engine
  and router.

Wave 2B computation core (implemented and unit-tested; **not** CA-verified tax law):

- `computeTaxCase()` implements salary, bank interest/other sources, Chapter VI-A deductions, old/new
  slabs, rebate, surcharge with marginal relief, cess, interest, TDS/TCS/advance/self-assessment credits,
  regime comparison and final payable/refund. Interface and limits: `docs/WAVE2_TAX_ENGINE.md`.
- The applied regime is a legal conclusion, not a by-product of arithmetic: it comes from the case
  election or the released `REGIME.DEFAULT_CODE`, with eligibility evaluated from released facts. Both
  regimes are computed; a lower liability never selects a regime, and FINAL blocks when the election is
  unknown, conflicting, ineligible or unresolved. `REGIME.ELECTION` records the sources and outcome.
- When interest is not `COMPUTED`, gross liability, credits and payable/refund are omitted (not zero) and
  an `INTEREST_UNVERIFIED` warning is raised; PREVIEW still returns a `NOT A TAX RESULT` disclaimer.
- Deterministic and decimal-exact: no clock/database/network inside the engine, caller-supplied
  `computedAt`, private decimal.js constructor, effective dates tested against the case period end.
- Every material amount has a calculation trace; missing, uncited or stale parameters, unsupported
  income heads, capital gains, losses and negative taxable income are explicit blockers.
- `ENGINE-SYNTHETIC-001` is a hand-derived engineering regression fixture whose
  period is labelled `SYNTHETIC_NO_STATUTORY_PERIOD` (no AY/TY or framework
  claim). It is permanently non-promotable, cannot approve a release and cannot
  satisfy R9.

Wave 2C application integration (verified at runtime; **not** statutory tax law):

- `POST/GET /api/v1/tax-cases/{caseId}/calculations`, `GET …/{runId}` and
  `POST …/{runId}/approvals` run the engine only from an authorised, confirmed
  snapshot and a named release. FINAL refuses unconfirmed cases and incomplete
  snapshots; PREVIEW converts blockers to warnings.
- Each `calculation_runs` row pins case, snapshot id and SHA-256, release code,
  kind and SHA-256, input hash, result hash, engine version, computation mode,
  status, trace, warnings/blockers and `computedAt`. Identical requests return
  the stored row; `forceNewRun` inserts a new sequence, supersedes the prior run
  and invalidates its active decision atomically (migration `008`).
- The only resolvable release is `ENGINE-TEST-NON-STATUTORY`; the provider refuses it
  when `NODE_ENV=production`. Every result persists as `NOT_A_TAX_RESULT` with a
  disclaimer; a statutory release code returns 404 because none exists.
- Maker-checker decisions bind run id, snapshot/release/output hashes, approver,
  note and time. REVIEWER/PARTNER plus MFA are required, self-approval and
  duplicate active decisions are refused, and an engineering decision is stored
  as `ENGINEERING_ACKNOWLEDGEMENT`, not a statutory CA approval.
- `/cases/[caseId]/calculations/[runId]` renders provenance, totals, every trace
  line with legal provision and source facts, warnings/blockers, supersession
  and the decision history.
- `apps/api/test/computations.integration.test.ts` (11 tests) proves the above
  through HTTP against embedded PostgreSQL.

### Design proposals (22 November 2026, refined 23 November 2026 — not approved, not implemented)

| Document | Covers | Gate |
| --- | --- | --- |
| `docs/WF001A_PREPARER_WORKSPACE_DESIGN_2026-11-22.md` | Eight-section preparer workspace, keyboard/autosave/ETag, provenance, persistent summary, readiness, PREVIEW labelling, unverified-interest display; §11–14 add the verified API reuse map, dependency graph, data-model implications and decisions D1–D6 | Owner approval; no new statutory logic required |
| `docs/MULTI_YEAR_TAXPAYER_DATA_ARCHITECTURE_2026-11-22.md` | Year-scoped facts, derived carry-forward ledger, unabsorbed depreciation, MAT/AMT credit, rollovers, provenance, additive migration strategy; §10–13 reconcile it with the inert `loss_balances` API and add decisions M1–M6 | CA specification for set-off/expiry; no ledger built |
| `docs/COMPUTATION_EXPORT_AND_FILING_DESIGN_2026-11-22.md` | Computation print, internal model → ITR-1 JSON adapter, pinned schema + business validation, approval versus export hash, manual filing tracker; §10–13 record that the package/filing contract and tables already exist but are unimplemented, and add decisions X1–X6 | Confirmed form/schema/validation/utility pairing and CA approval; adapter registry stays empty |

The 23 November audit also found: `POST /input-snapshots` refuses incomplete inputs without a
reason+token override, so a live preview needs the override flow; no endpoint exposes rule-release
metadata or election options, so Phase 3 needs the read-only release endpoint proposed as D1; and
`loss_balances` is stored but passed to the engine as `[]`.

## 2. Capability status by area

Counts are purpose-specific; they are not interchangeable and not a measure of tax completeness.

### Infrastructure and platform

| Item | Status |
| --- | --- |
| Monorepo, strict TypeScript, lint/format, build, tests | Verified |
| PostgreSQL migrations and RLS | Verified (9 migrations, 41 tables, 32 forced-RLS) |
| Database privilege separation and role guards | Verified at runtime |
| API authentication (OIDC + sessions + CSRF + RBAC) | Implemented and tested with a fake provider and an end-to-end local development provider over HTTP; live Keycloak realm not exercised |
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
| Extracted-fact review, corrections, append-only history | Runtime-tested; exercised in a browser by `e2e/02` (accept, correct, reject, history, CSRF denial) |
| Reconciliation runs and item resolutions | Runtime-tested for Form 16 salary/TDS scenarios |
| Confirmed-input snapshot v2 with completeness blockers and override token | Runtime-tested |
| OCR/scanned-document extraction | Not implemented |
| Broker/MF, Tally and prefill importers | Not started |

### Tax engine

| Capability | Status |
| --- | --- |
| Decimal money primitives, rounding, trace, effective-date routing | Implemented with tests; no tax provisions |
| Input snapshot assembler | Verified |
| Confirmed-snapshot computation run API, persisted trace, reviewer screen and maker-checker decisions | Runtime-tested through HTTP and exercised in a browser by `e2e/03`–`e2e/06` (banner, trace, superseded block, permission and maker denials, approval); engineering-test release only |
| Rule release envelope, validation, version comparison, release locks | Implemented and tested (26 tax-rules tests); no statutory release |
| Salary, other sources, deductions, slabs, rebate, surcharge, cess, interest, credits, regime comparison | Implemented and unit-tested with synthetic parameters only (`ENGINE-SYNTHETIC-001`, `SYNTHETIC_NO_STATUTORY_PERIOD`); **not CA-verified, not released** |
| Regime election resolution (default, election mapping, eligibility facts) | Implemented and unit-tested with synthetic release parameters; statutory elections await CA specification |
| Statutory interest (234A/234B/234C or 2025-Act equivalents) | Not implemented; generic interpreter only, liability omitted while unverified |
| House property, PGBP/presumptive, capital gains, loss set-off | Not started; explicit blockers |
| Statutory AY 2026-27 parameter release | Blocked — no archived bytes for the consolidated 1961 Act, the 1962 Rules chain or the 2026 Rules; Finance Act 2025 is archived but not yet mapped provision-by-provision; no CA reviewer sign-off |

### Return adapters and QA

| Capability | Status |
| --- | --- |
| ITR-1 statutory source matrix and schema/validation pinning records | Catalogue only |
| ITR-1 AY 2026-27 adapter | Not started; adapter registry intentionally empty until schema release and CA approval |
| Any official-schema validation of a computed return | Not started |
| Approved golden cases | 0 of the 25–30 target; `GOLD-AY2026-ITR-1-001` reserved as `DRAFT`; QA-001A/QA-001C blocked on CA reviewer |

### Backlog

`docs/backlog.csv` has 77 tickets (data rows counted from the `Status` column):
**Done 7, In Progress 44, Not Started 18, Blocked 8**. The eight blocked tickets are `QA-001A`,
`QA-001C`, `ERI-001` and `LEGAL-001`–`LEGAL-005`; the five LEGAL tickets are the R2
`LEGAL_SOURCE_REQUIRED` queue (1961 Act ss. 288A/288B rounding, 2025 Act s. 516 rounding, 1962
Rule 119A interest-base rounding, 2026 Rules interest-base rounding, and the new provision-level
234A/234B/234C interest specification).
The ticket-by-ticket evidence register is `docs/BACKLOG_RECONCILIATION.md`. "Done" requires
acceptance criteria, tests, runtime verification, documentation and any required approval — a module
existing is not evidence. Wave 2 moved five engine tickets to In Progress; none qualifies as Done.
`SEC-003` records the P4 work. Increment 1 completed the browser suite, curated evidence and usability
report, so its acceptance criteria — sign-in, MFA/RBAC/CSRF denial, document and computation review,
and maker-checker behaviour through a real browser — are demonstrated.

## 3. Known limitations and open external dependencies

- Docker, Redis, MinIO and a live ClamAV daemon are unavailable here; the embedded PostgreSQL harness
  is the verified database runtime. No Compose service, BullMQ broker, S3 store or clamd connection
  is claimed as executed.
- No live Keycloak realm, MFA enrollment or production OIDC run. Authentication is exercised against
  a fake provider and the loopback development provider; the browser suite drives the loopback
  provider only, and role-level MFA is not ADR-029 step-up.
- No OCR, no CA layout sign-off for Form 16 variants.
- No tax rule releases, no CA-approved expected results and no approved golden cases; the engine is
  verified only against synthetic engineering parameters.
- The consolidated Income-tax Act, 1961 text, the 1962 Rules chain, the 2026 Rules and Finance Act 2026
  are recorded in the source register as URLs only; their bytes are not archived, so no release can cite
  them with a verified SHA-256. Finance Act 2025 bytes are archived (SHA-256
  `6eb45d58…202204`) but its First Schedule is not yet mapped to provisions or CA-approved. This is the
  controlling external blocker for statutory computation.
- Statutory interest is unvalidated: the engine has a generic provision interpreter, not an approved
  234A/234B/234C (or 2025-Act equivalent) implementation. Where interest cannot be computed, liability
  figures are omitted rather than shown as zero (`docs/reviews/INTEREST_*_2026-11-22.md`).
- Backups/restore drills and monitoring are not implemented.
- The baseline is committed locally only; the owner deferred off-machine remote setup this cycle, so
  there is still no Git remote and the GitHub Actions workflow has not run on a hosted runner. This is
  an open owner action (single-machine risk remains).

## 4. Wave 2 transition plan

1. CA submission and approval of the first five golden cases (QA-001A/QA-001B/QA-001C).
2. Complete the ITR-1 statutory source matrix (`03_Finance_Acts`, Rules, schema/validation pairs).
3. Rule specifications for the first salary and interest scenarios, with effective dates, citations,
   source hashes, release IDs and reviewer approval (RULE-001/RULE-002).
4. Salary engine with traces: code complete and synthetic-tested; awaiting the CA-approved release
   and fixture (TAX-003A).
5. Other-sources engine: bank interest implemented; house property not started (TAX-003B).
6. Deduction engine: Chapter VI-A implemented behind a released allow-list; exemption computation
   not started (TAX-005A/TAX-005B).
7. Regime comparison, slabs, rebate, surcharge, cess and marginal relief: implemented and
   synthetic-tested; awaiting rule release (TAX-007A/TAX-007B).
8. Credits and the payable/refund bridge: implemented and synthetic-tested, published only when interest
   is fully computed; awaiting rule release (TAX-008A/TAX-008B). Statutory interest itself is
   **blocked on CA specification** (`docs/reviews/INTEREST_SPECIFICATION_FOR_CA_2026-11-22.md`).
9. ITR-1 adapter bound to the pinned AY 2026-27 schema and validation release (ITR-002A), with
   official-schema verification (ITR-003).
10. CA review and a validated JSON export; adapter activation only after CA approval of the exact
    schema/validation release.

No statutory tax computation may be activated, released or presented as verified before its legal
sources and expected results are approved. Engine code exists only to prove arithmetic and the
pipeline under synthetic parameters. Extracted facts remain proposals until a preparer confirms them.

## 5. Historical documents

| Document | Date | Purpose |
| --- | --- | --- |
| `docs/WAVE0_WAVE1_CHECKPOINT_2026-11-21.md` | 2026-11-21 | Foundation checkpoint evidence |
| `docs/WAVE1_DOCUMENT_WORKFLOW_CHECKPOINT_2026-11-21.md` | 2026-11-21 | Document-workflow checkpoint evidence |
| `docs/WAVE1.5_DOCUMENT_INTELLIGENCE_CHECKPOINT_2026-11-21.md` | 2026-11-21 | Document-intelligence checkpoint evidence |
| `docs/REMEDIATION_2026-11-21.md` | 2026-11-21 | Remediation record: privilege separation, tests, extractor factory and hardening |
| `docs/WAVE2_RULE_RELEASES.md` | 2026-11-21 | Wave 2A: release envelope, CA approval, version comparison and rollback |
| `docs/WAVE2_TAX_ENGINE.md` | 2026-11-21 | Wave 2B: computation modules, parameter/trace/blocker contracts, limitations |
| `docs/WAVE2_CHECKPOINT_2026-11-21.md` | 2026-11-21 | Wave 2 checkpoint: delivered artefacts, runtime evidence, external blockers |
| `docs/reviews/INTEREST_ARCHITECTURE_REVIEW_2026-11-22.md` | 2026-11-22 | C2: what the generic interest interpreter is and is not; findings and consumer fix |
| `docs/reviews/INTEREST_SPECIFICATION_FOR_CA_2026-11-22.md` | 2026-11-22 | C2: provision-level 234A/234B/234C specification and independent examples for CA review |
| `docs/WF001A_PREPARER_WORKSPACE_DESIGN_2026-11-22.md` | 2026-11-22 | Priority 4 revised workspace design (proposal) |
| `docs/MULTI_YEAR_TAXPAYER_DATA_ARCHITECTURE_2026-11-22.md` | 2026-11-22 | Priority 5 multi-year data architecture (proposal) |
| `docs/COMPUTATION_EXPORT_AND_FILING_DESIGN_2026-11-22.md` | 2026-11-22 | Priority 6 print, JSON adapter, validation, hash approval and filing tracker (design) |

## Phase 6 — real-world import validation readiness (23 November 2026)

No genuine portal file has been supplied, so **no official compatibility is claimed**. Built: an official-source register kept apart from the contract adapters (`official-sources.ts`, every entry `UNVERIFIED_NO_ADAPTER`); a values-free validation framework and CLI (`pnpm validate:import-samples`, `sample-validation.ts`) that records hash, format, structure, counts and failures for authorised files in the git-ignored `import-samples/`; `checkImportIdentity` for secure client association through the existing PAN fingerprint (not yet wired, because no adapter reads a PAN); reconciliation tightened so amount alone never pairs a credit and a credit dated outside the case financial year is flagged; an end-to-end browser test (`e2e/10-import-pipeline.spec.ts`) covering import, proposals, reconciliation, accept/correct/reject/escalate, confirmed facts, a new immutable snapshot and preview, and unchanged earlier snapshot and run. Documents: `IMPORT_VALIDATION_FRAMEWORK.md`, `RECONCILIATION_SPECIFICATION.md`, `CA_VALIDATION_PACKAGE.md`, `RUNTIME_MATRIX.md`. **Verification:** full `pnpm verify` on Node 26.13.0 / pnpm 12.21.0: 776 unit and integration tests passed (1 skipped) and 58 browser tests passed (1 headed-only skipped). Node 22.12.0 and 24 were not available at that point.

## Phase 7 — supported-runtime matrix and CA sample preparation (23 November 2026)

**Engineering verification.** Node 22.12.0 and 24.11.1 were installed with nvm-windows (owner-approved), side by side with 26.13.0, and the full `pnpm verify` was run on each with pnpm 12.21.0 after `pnpm check:node`: 776 unit and integration tests passed (1 skipped) and 58 browser tests passed on each, with no failures. The runtime requirement is unchanged (`docs/RUNTIME_MATRIX.md`). The CI matrix has still not run on a hosted runner.

**Real-source validation: none yet.** No genuine authorised portal file has been tested. Every official format stays `UNVERIFIED_NO_ADAPTER`; official portal downloads are never fed to contract adapters; the validator keeps its authorisation and no-values rules; PAN identity matching is not wired into any parser. The sample manifest now also covers Form 16 and a completed historical return (`FORM_16`, `HISTORICAL_RETURN`, both unverified, no contract adapter) and records assessment/tax year, download date and utility/revision without taxpayer values. Intake checklist: `docs/SAMPLE_SUBMISSION_CHECKLIST.md`.

**CA approvals outstanding.** Reconciliation criteria, possible matches, duplicates, unmatched records, financial-year boundaries and TDS identity (`docs/RECONCILIATION_REVIEW_REPORT.md`, matching behaviour unchanged); the seven reconciliation questions; surcharge relief and interest specifications; golden cases (QA-001A/B/C); real samples and official field mappings.

**Backlog.** `docs/backlog.csv` is unchanged at 77 tickets: no ticket's acceptance criteria are met by this phase (IMP-001, REC-001 and REC-002 stay In Progress; QA-001A stays Blocked).

## Phase 8: connected case workflow (23 November 2026)

Connected in the browser: case creation (wizard), profile, salary, other sources, deductions, credits and regime election, source-document upload and fact acceptance, contract-fixture imports (official formats remain `UNVERIFIED_NO_ADAPTER`), reconciliation decisions, immutable snapshot and engineering run, a case-status control (start collecting, mark collected, submit for review), the reviewer queue, and the reviewer run page. New this phase: a read-only "Submitted inputs" panel with per-entry source provenance read from the frozen snapshot; readiness tiers for reviewer decisions (escalated reconciliation items) and information, and a warning when inputs change after the latest snapshot; and a server-side guard that refuses READY_FOR_REVIEW until an input snapshot exists. Journey test: `e2e/11-case-journey.spec.ts` (one synthetic case from the wizard to a reviewer decision, with negative paths for an empty case, a stale If-Match, a preparer deciding their own run, a superseded run, changes after snapshot and after approval, and a failed run). Every run remains NOT A TAX RESULT. No migrations.

Superseded by Phase 8.1 below: readiness is now computed by the server and snapshot currency no longer relies on timestamps.

## Phase 8.1: readiness and snapshot integrity (23 November 2026)

**Readiness API.** `GET /tax-cases/{caseId}/readiness` (operation `getCaseReadiness`, permission `case:read`) is computed on every request by `CaseReadinessService` in `packages/application/src/case-readiness.ts` from persisted data only: profile, case setup and assignments, documents, confirmed facts, income items, snapshot completeness requirements, the latest reconciliation run per type with its items, calculation runs and snapshot currency. It returns an overall state, the three dimension summaries, per-classification counts, a snapshot block, a submission block and a list of items. Each item has a stable id, one of BLOCKING, REVIEW_REQUIRED, WARNING, INFORMATION or RESOLVED, an optional NOT_STARTED work state, a section (the web maps it to a page and anchor) and an optional target id. The web workspace renders this response and no longer assesses readiness in the browser. It encodes workflow readiness only, no statutory eligibility rule. Classification choices a CA or owner may want to revisit: an escalated reconciliation item is REVIEW_REQUIRED and blocks submission; an undecided difference is a WARNING and does not; a missing taxpayer profile is a WARNING because engineering computation does not need it.

**Snapshot currency.** Method: canonical input-state comparison. `buildInputState` (tax-inputs.ts) builds the six input sections a snapshot freezes (confirmed facts, income items, deduction claims, tax credits, tax elections, loss balances) and snapshot creation now uses the same function; `inputStateSha256` hashes them after a JSON round trip. `TaxInputService.snapshotCurrency` hashes the live state, hashes the same sections of the latest stored snapshot payload and compares. Because it compares content and not timestamps, every mutation path is covered: creating, editing and deleting an income item, deduction claim, credit or election; confirming, superseding or disputing a fact (which is what a reconciliation decision or a fact review does); and loss balances. A proposed fact is not an input and does not make a snapshot stale. A snapshot whose payload lacks the sections (older schema) is reported UNVERIFIABLE and is treated as not current. Nothing is written, so historical snapshots and runs are untouched.

**READY_FOR_REVIEW guard.** `TaxCaseService` now receives a guard that calls the same readiness service on the server. The transition is refused with 409 and the reasons unless a snapshot exists, it is current, and there is no BLOCKING and no REVIEW_REQUIRED item. The If-Match check, role permission and transition map are unchanged. Nothing the browser sends is trusted; the workspace button is disabled with the same reasons as a convenience only.

**Tests.** `packages/application/src/case-readiness.spec.ts` (12 unit tests); `apps/api/test/readiness.integration.test.ts` (13 PostgreSQL tests: empty case, complete case with current snapshot, add, edit, delete and fact-change staleness, direct-API bypass, stale If-Match, superseded snapshots unchanged, and two tenants: each reads and writes its own records, tenant B cannot read or modify tenant A through any case path, identifier guessing fails in both directions); the browser journey now covers an open escalation blocking submission, a reviewer decision making the snapshot stale, a fresh snapshot, and submission. Existing database RLS tests are unchanged.

**Limitations.** Readiness reads each section through the existing services, so a transient failure of one section is reported as an "unavailable" warning, not as empty; tenant and permission errors are never swallowed. The two-tenant coverage runs through the API against PostgreSQL with row-level security, not in a browser. Loss balances can only be created in the database, so their staleness is covered by the same hash but has no API test.

## Phase 9A: statutory salary specification, AY 2026-27 (23 November 2026)

Review package under `docs/statutory/AY2026-27/`: legal source register, computation specification, regime comparison, supported scope, golden-case register with 16 machine-readable candidates (all `UNAPPROVED_CANDIDATE`), a CA decision and sign-off register (16 open questions) and a proposed release manifest kept outside `packages/tax-rules/releases/`. **No computation code, rule file, release or fixture under `packages/` was added or changed, the synthetic release is untouched, and nothing is CA-approved.**

Source position (the controlling finding): only the Finance Act 2025 (hash recorded) and Notification 45/2026 are archived. The Income-tax Act, 1961 text, the Income-tax Rules, 1962 (rules 2A, 2B, 2BB, 3), the Finance (No. 2) Act 2024 and the CBDT notifications and circulars on the section 17(2) prescribed limits are **not archived** (blockers B-01 to B-09); the official hosts returned HTTP 403 earlier and no access control was bypassed or retried in this increment. From the archived Finance Act 2025 the package records, as `VERIFIED_ARCHIVED`: no amendment to ss.15, 16 or 17(1)/(3) or to the section 10 salary exemptions; two monetary limits in s.17(2) became "such amount as may be prescribed" from 1 April 2026; s.115BAC(1A) gained the 4/8/12/16/20/24 lakh slab table from AY 2026-27. Every other statement (standard deduction amounts, HRA percentages, entertainment allowance, the section 115BAC exclusions) is labelled `DRAFTER_UNVERIFIED` and may not be implemented until sourced and CA-confirmed (R2).

Backlog: TAX-003A ("CA-approved salary specification") is **not** satisfied, because no CA has approved anything; its status is unchanged and no ticket moved. Phase 9B must not start until the decision register records approval and the source blockers close.

## Phase 9A.3: scope and fixture corrections for CA review (23 November 2026)

Documentation and candidate-fixture changes only, under `docs/statutory/AY2026-27/` (see `SALARY_REVISION_LOG_9A3.md`). The supported scope and specification were revised to the reviewed Q16 recommendations (block only where the salary figure could change; period-based HRA; overlapping employers; D-02 tracked for the following tax year), Notification No. 133/2025 was recorded as an identified, not archived, B-04 source, and the 16 candidates were converted to fixture format `candidate-2` (employer categories, `SAL.*` parameters, per-step provisions and verification labels). All 13 expected amounts are unchanged and independently recomputed; the three blocked cases still carry no amount. Every candidate remains `UNAPPROVED_CANDIDATE` and outside `packages/qa-fixtures/cases`; no CA decision is recorded; TAX-003A is not complete; no code, rule, release or source changed.

## Phase 9A.4: remaining salary design decisions (23 November 2026)

Documentation and candidate fixtures only (see `docs/statutory/AY2026-27/SALARY_DESIGN_DECISIONS_9A4.md` and `FINAL_CA_REVIEW_CHECKLIST.md`). New decision proposals Q17 to Q20 (taxpayer-level HRA across overlapping employments, Notification 133/2025 commencement and the retained pre-amendment thresholds, PSU eligibility for section 16(ii) with the ITR-1 validation rules recorded but not adopted, HRA without actual rent) with every decision field blank. Twelve new synthetic candidates (SAL-C17 to C28, 23 computed in total with the original 13 unchanged, 5 blocked) remain `UNAPPROVED_CANDIDATE` outside the QA fixture directory. Notification 133/2025 stays `IDENTIFIED_NOT_ARCHIVED`. Verified on Node 26.13.0; no code, rule, release or source changed; TAX-003A not complete; Phase 9B not started.

## Salary specification baseline freeze: `CA_REVIEW_PENDING` (23 November 2026)

Commit `c587e2f` is the salary candidate-specification baseline. Phase 9A.4 is complete as an engineering and documentation exercise; it is **not** a CA-approved statutory specification. Project status: `CA_REVIEW_PENDING`.

Until formal CA review decisions are received: the 28 candidate fixtures and their expected amounts are not modified; nothing is promoted into `packages/qa-fixtures/cases`; no legal verification status changes; B-01 to B-09 and TAX-003A stay open until evidence meets their acceptance criteria; no statutory rule release is created or modified; the synthetic release is untouched; Phase 9B does not begin; nothing is pushed.

**Exception recorded 23 November 2026 (commit `6947ec0`, Stage 0A).** The baseline is no longer literally the tree at `c587e2f`. Stage 0A corrected a statement in the salary package that excluded Finance Act 2026 categorically from AY 2026-27 (its s.2 and First Schedule Part I-A carry the AY 2026-27 rates), and updated the retrieval-policy text. It edited `SALARY_LEGAL_SOURCE_REGISTER.md`, `SOURCE_ACQUISITION_READINESS.md`, `SOURCE_ACQUISITION_RECORDS.md` and `Q1_RETRIEVAL_DECISION_DRAFT.md`. No legal verification status was promoted, no fixture or expected amount changed, and nothing was promoted into `packages/qa-fixtures/cases`. The freeze rules above still apply from `6947ec0`; the correction is listed here so it is not mistaken for a silent change.

Each formal decision is recorded individually in `docs/statutory/AY2026-27/SALARY_CA_DECISION_REGISTER.md` with reviewer identity, date, supporting source and rationale. Approval is never inferred from verbal suggestions or from completed engineering checks. Development resumes only after the Phase 9B prerequisites in `CA_REVIEW_PACK.md` are satisfied.

## Phase 10: ITR-1 review draft, return identity and frozen review packages (23 November 2026)

Two parallel tracks were set: the owner obtains the official sources B-01 to B-09 and the CA sitting for Q1–Q20 (the
critical path to a statutory rule release), while engineering builds the second half of the ITR-1 slice against the
archived candidate schema. Detail, gates, protections and limits: `docs/ITR1_REVIEW_DRAFT_2026-11-23.md`.

Built (review aid only, not filing-capable): a pure candidate ITR-1 AY 2026-27 adapter (no rounding, no invented fields);
a read-only draft endpoint validated against the pinned `ITR-1_2026_Main_V1.1.json`; encrypted return identity
(migration `011`); frozen, immutable, encrypted review packages with hash-bound review acknowledgements and a filing
approval that is always refused while Gates A, B and C are open (migration `012`). The ITR-001 and ITR-003 tickets keep
their statuses: the schema release stays `CANDIDATE`, and no statutory rule release or CA-approved golden case exists.
Identity data is masked in every browser response; the package hash covers the unmasked payload.

Not done and not claimed: export, download, submission, ERI, the department's business-rule validation, rounding policy,
return-filing section code, verification block and software ID, representative assessees, any real client data.

Phase 10 follow-up (23 November 2026, review fixes): freezing a draft that returned to an earlier payload no longer
returns the superseded version (migration `013`); identity writes, server-side decrypts, freezes, reviews and refused
approvals are audited without values; the field protector supports a current key id plus retired keys, and an unavailable
protector answers 503; the package list no longer decrypts payloads; the schema folder is found by searching upward or
`ITR_SCHEMA_DIR`. Open: key custody, escrow, rotation tooling and recovery drills (OPS-001, exit checklist B5).

## Phase 11: Stage 0B evidence and release control plane (24 November 2026)

Built the Stage 0B control-plane foundation without adding statutory tax logic. Migration `014_stage0b_control_plane` adds firm-scoped, forced-RLS tables for source evidence, CA decisions and linked sources, golden-case intakes and recovery controls. The application service enforces state order, optimistic versions, maker-checker separation and role authority; the API exposes typed OpenAPI operations; `/control` provides the source vault, CA decision register, golden-case intake, readiness summary and OPS-001 evidence controls.

Key protections: source evidence moves `RESEARCH_RETRIEVED → ARCHIVED → IDENTITY_CONFIRMED → CA_CONFIRMED`; a changed source is a new superseding artefact, never an overwrite. CA requesters cannot answer their own questions. Golden-case submitters cannot approve their own intake; approval requires independently derived expected values and a payload hash. Recovery controls cannot be marked passed without evidence.

Node 22.12.0 headed PDF investigation passed in 807 ms with the existing timeout unchanged. This is recorded separately in `docs/STAGE0B_CONTROL_PLANE.md`; it does not replace the full runtime-matrix records.

Verification: full `pnpm verify` passed on Node 26.13.0 / pnpm 12.21.0 after migration `014`; **834 unit/integration tests passed with 1 skipped**, and **96 browser tests passed with 1 headed-only skip**. The browser suite includes the new `/control` readiness test. Generated screenshot side effects were restored.

Not done and not claimed: owner/CA source intake, Q1–Q20 decisions, five real CA-approved golden cases, actual OPS-001 backups/restore drill, off-machine repository approval, production storage/queue/IdP, ERI, statutory release, export or filing compatibility.

## Case workspace consolidation: the canvas is the only workspace (27 November 2026)

`/cases/<id>` is now a redirect to `/cases/<id>/canvas`; the legacy 51 KB `case-workspace.tsx` and its `workspace-shell` helper are deleted. A bare case URL, the wizard's landing page and the dashboard's single **Workspace** link all open the canvas, and a missing case shows the canvas's "Case unavailable" state (asserted by `e2e/07` and `e2e/11`).

Parity audit. Every legacy section now has a canvas home:

| Legacy section | Canvas home |
| --- | --- |
| Case readiness (three dimensions) | Review & Sign drawer, "Case readiness" |
| Case status / progress | Review & Sign drawer, "Case status" |
| Missing information | Review & Sign drawer, "Missing information" |
| Basic information | "Assessee and filing basis" card (profile form under the details control) |
| Case and assignments | Review & Sign drawer, "Case and assignments"; the anchor strip also shows preparer and reviewer |
| Salary, other sources, deductions, taxes paid, elections | The sheet cards (same schedule components) |
| Documents | AIS / Docs dock, "Documents" |
| Recorded facts | AIS / Docs dock, "Recorded facts" |
| Imports and reconciliation | AIS / Docs dock, "Imports and reconciliation" |
| Reconciliation runs | AIS / Docs dock, "Reconciliation runs" |
| Calculation runs and preview | Explain drawer (preview) and Review & Sign drawer (run list with mode, status, release, superseded state) |
| Review decision | Review & Sign drawer, "Review decision" |

Readiness and preview "Resolve in" links now use canvas anchors (`#sheet-*`, `#drawer-*`) instead of the removed `#*-heading` ids, and `?drawer=ais|review|explain|portal|queue|notices|ops` deep-links to a drawer.

Named known gaps (not silently dropped):

- **Case setup editor.** The legacy "Case setup" checkboxes could add and remove any income category. The canvas only adds House property, Capital gains and Business heads from the anchor strip; it cannot remove a head or change the Salary and Other sources categories. The server-side 412/409 handling is still exercised through the add-head path (`e2e/07`).
- **Refresh control.** The legacy "Refresh workspace" button and "Loaded at" stamp are gone; the page reloads data after every save and a browser reload refreshes everything else.
- **Two-column table layout** of the legacy runs table (Mode, Status, Result, Approval columns) is replaced by the compact run list; the approval decision for the latest live run is in "Review decision".

Browser tests were rewritten against canvas selectors rather than deleted; the shared helpers are in `e2e/helpers.ts`. The six-step wizard (`/cases/new/wizard`, `new-case-wizard.tsx`, its Zustand store) was deleted on the owner's decision (27 November 2026); `/cases/new` (`rapid-case-creation.tsx`) is the only case-creation flow. `lib/wizard.ts` and `lib/wizard-schemas.ts` remain because the rapid page, profile form, canvas and dashboard import them (renamed `lib/case-intake.ts` and `lib/case-intake-schemas.ts` in the 27 November 2026 cleanup, with the wizard-only step list and setup/income schemas removed). `e2e/08-wizard.spec.ts` became `e2e/08-new-case.spec.ts` with the same seven tests against the rapid page. Gaps versus the wizard, closed on 27 November 2026: `/cases/new` now has a review step (nothing is written until "Confirm and create case"), a profile step for a brand-new client (enter it after the client is created, or skip it and add it on the canvas; unsaved edits block "Continue"), and a discard prompt on the dashboard link plus a browser unload prompt once anything is started. A new client record is created at confirm and stays in the client list if the user then leaves; there is no server-side draft (WF-001B). The rapid page also offers the prior-year ITR roll-forward. `e2e/08-new-case.spec.ts` has three more tests for these steps. WF-001A stays In Progress (guided shell on the canvas); WF-001B (server-saved draft and resume) remains owner-deferred and Not Started, because neither flow ever persisted a partial draft.

## Phase 12: import and roll-forward advisory guards (27 November 2026)

**A — import association guard (advisory, no tax rules).** The structured TaxSuite import contracts (prefill, AIS, Form 26AS) may declare the taxpayer PAN and assessment year. `ExtractionService` now rejects an upload whose PAN does not match the case's client (compared through the existing keyed PAN fingerprint) or whose assessment year differs from the case's, with failure code `IMPORT_IDENTITY_MISMATCH`, no facts kept, and the PAN masked to its last four characters in every message, failure record and audit entry. For OCR/PDF text (Form 16) a year difference only raises a pending `IDENTITY.MISMATCH_FLAG` proposal for the preparer (R12); that extractor reads no PAN. A client without a PAN on record is flagged, not blocked, and a case with no assessment year (a Tax Year case under the 2025 Act, R3) cannot be year-checked, so a declared year there is only flagged. Flags are `IDENTITY.MISMATCH_FLAG.<kind>` proposals that reconciliation ignores; a preparer dismisses one with REJECT, and ACCEPT would record it as a confirmed fact, so REJECT is the normal choice. The worker now receives the same field-protection keys as the API (`FIELD_ENCRYPTION_KEY`, `FIELD_FINGERPRINT_KEY`); where they are missing, a structured file that declares a PAN is rejected as unverifiable. Raw portal downloads declare no identity and are not matched; no official layout is claimed. Tests: application and ingestion unit tests, five API integration cases, `e2e/20-import-identity.spec.ts`. Limitation: the guard only sees identity the contract file declares.

**B — prior-year missing-item alert (advisory, no tax rules).** `apps/web/src/lib/itr-rollforward.ts` gained `findMissingItems`: given a prior-year ITR JSON the preparer supplies and the case's current inputs (income items, deduction claims, capital-transaction count), it lists income heads, interest/dividend categories and Chapter VI-A catalogue provisions that last year's return reported with a non-zero amount and that are absent now, each as "confirm closed or missing document". Data check (what was inspected): `tax_cases` has a unique key on firm, client, period and purpose, so a prior-year case for the same client is reachable in principle, but nothing links a case to the one before it (no carried-from column in migrations 001–017), `taxpayer_identities` (migration 011) is one row per client rather than per year, and a client or case may simply begin this year or have been filed elsewhere. What a prior case holds is also what was entered, not what was filed. So the comparison uses the prior-year return JSON the preparer supplies, which is the record of what was filed; the report says so (`basis: UPLOADED_PRIOR_JSON_ONLY`) and the UI states that earlier cases are not consulted. It is pure and deterministic, never fills a value or changes data (R14), computes no tax and carries amounts as the decimal text found in the file. A panel "Compare with last year's return" on the case page reads the file in the browser (nothing uploaded or stored). Limits: key matching is tolerant, not verified against an archived official ITR schema release, so an item it cannot recognise is not listed and an empty result is not evidence that nothing was missed; heads other than salary, house property, capital gains and business are not compared; a prior file that is not the immediately preceding assessment year is called out. Tests: unit tests in `itr-rollforward.test.ts`, `e2e/21-prior-year-alert.spec.ts`.


## Phase 13: user-assisted official-data acquisition (29 November 2026)

The first AY 2026-27 acquisition slice adds tenant-scoped portal fetch runs and per-artifact state, a local visible-browser adapter for prefill JSON, AIS JSON/PDF, TIS PDF and Form 26AS text/PDF, and a case-level fetch UI. Login, OTP and CAPTCHA stay with the user; no portal credential or persistent browser profile is stored. AIS generation can resume through Activity History. Originals are content-validated and registered through the existing document gate; encrypted AIS and 26AS ZIP originals remain intact while decrypted/extracted derivatives carry parent lineage. Candidate raw layouts emit proposals only, evidence-only originals get no tax facts, and repeated hashes are reused. Reconciliation accepts a selected derivative set so repeated portal versions are not combined. ERI portal mode and Form 168 are deliberately not enabled. Exact live selectors, encryption mappings and raw layouts remain owner-unverified under A-103 to A-107; no authenticated portal call has been made.
