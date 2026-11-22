# WF-001A revised design — preparer tax-data workspace

**Status:** proposal for owner approval. No code, schema or statutory behaviour is authorised by this
document. It supersedes the WF-001A increment plan described in `docs/PROJECT_STATUS.md` §1 for
future increments; increments 1–5 already delivered (registry, dashboard, workspace, wizard, taxpayer
profile, readiness shell) remain as built.

**Date:** 22 November 2026. **Framework scope:** AY 2026-27 (Act 1961) and TY 2026-27 (Act 2025)
workflows remain separate; this workspace is framework-agnostic and renders whatever release and
period the case pins.

## 1. Purpose and scope

WF-001A becomes the preparer's single workspace for entering and reviewing period-specific tax data
for one case. The first implementation phase (owner directive, 23 November 2026) covers:

- basic information, salary, other sources, Chapter VI-A deductions, taxes paid and credits, regime
  and elections, and a computation/review view;
- keyboard-first data entry with plain-language validation;
- a persistent tax summary that never claims a statutory result.

**Not in scope:** house property, ITR-2/3/4, capital gains, PGBP/presumptive, Tally or broker import,
OCR, ERI or portal automation, statutory computation, approved expected results. House property is
listed in §3 only to show where it will attach; it is disabled with a reason and has no form in this
phase.

> **Refinement (23 November 2026).** Sections 11–14 were added after auditing the web workspace
> ([case-workspace.tsx](file:///D:/Codes/Income%20Tax%20Tool/apps/web/src/app/cases/%5BcaseId%5D/case-workspace.tsx)),
> the tax-inputs controllers and `api/openapi.yaml` against this design. They record the verified API
> reuse map, dependencies, data-model implications and the decisions still open before Phase 2 code.

> **Implementation note (23 November 2026).** Phase 2 increment 1 is built. The workspace renders
> the client-level basic-information form and editable salary/other-income schedules through the
> existing `taxpayer-profile` and `income-items` APIs: React Hook Form with Zod resolvers, amounts as
> decimal strings, per-record ETag/If-Match writes, recorded source references and explicit stale
> (412) and locked (409) messages. Saving a value never confirms a fact. House property remains a
> disabled notice. Evidence: `docs/evidence/p4/25`–`26`.
>
> **Implementation note (23 November 2026, increment 2).** Deduction claims and taxes paid/credits
> are now editable through the existing `deductions` and `tax-credits` APIs with the same form,
> decimal, If-Match and error conventions. The deduction form records provision code, claimed amount
> and evidence status only; eligible/approved amounts are not inputs and no cap or eligibility is
> computed. The credit form records type, claimed amount, deductor/bank, challan/certificate
> reference and optional payment date; a matched amount comes from reconciliation, not this form.
> Because the merge-patch contract omits `provisionCode` and `creditType`, both are fixed once
> recorded and the UI says so. The API's provision-code format requires a leading letter, so a
> statutory label such as 80C is recorded as a code like `SEC_80C` until released rule metadata
> supplies canonical codes (D1/D3). Elections remain read-only pending D1 and D2, and the preview
> stays engineering-only on the stored run (increment 3). Evidence: `docs/evidence/p4/27`.
>
> **Implementation note (23 November 2026, increment 3).** The workspace can now produce an
> engineering preview. `GET /rule-releases?framework=` implements the read-only half of D1: it
> returns release identity (code, kind, framework, status, label, statutory flag, effective range)
> and the election definitions the release resolves (`REGIME_PREFERENCE`), never rule parameters,
> parameter sources or hashes. It returns an empty list when the engineering release is disabled or
> covers another framework. The preview panel shows the resolved release and snapshot requirements,
> requires a written 10–1000 character reason before overriding blockers (D4), then posts an input
> snapshot and a `PREVIEW` run through the existing endpoints and links to the existing run view,
> which carries the `NOT A TAX RESULT` badge and the unverified-interest note. Regime is never
> selected by comparing tax. Evidence: `docs/evidence/p4/28`–`29`.
>
> **Implementation note (23 November 2026, increment 4).** Elections are editable through the
> existing elections CRUD. The form offers the election codes and value suggestions the resolved
> release declares (datalist; nothing is invented when the server resolves no release, in which case
> adding is disabled) and records an optional effective-from date and source reference. The election
> code is fixed after creation because the merge-patch contract omits it. Recording an election
> declares it and creates no fact; the regime applied to a run is resolved by the release, and the
> case's `selectedRegimeCode` is displayed read-only per D2. Evidence: `docs/evidence/p4/30`.
>
> **Implementation note (23 November 2026, increment 5, D7).** Election values are now validated by
> the server against the release that covers the case framework and period — the case's 1961/2025
> framework and its registered period dates decide which release definitions apply, and the client
> only submits a code and value. An undefined code, an undeclared value, a non-text value, a date
> outside the release/case window or a reversed range is a 422 field error; a case whose framework
> has no covering release accepts no election. One active election per election code is rejected as a
> duplicate in the service and by a unique index (migration `009`), because an election is a single
> current declaration changed through `PATCH` with revision history, not a new row. A stale election
> `PATCH` now returns 412. Whether the taxpayer may exercise an election remains the engine/legal
> question and is not decided by the workspace or this endpoint.

## 2. Information architecture

```
Client (firm client master)
└── Taxpayer (client-level profile: identity, residence, representative flag)
    └── Tax Year (open period registry entry: framework + AY/TY)
        └── Return (case: purpose, preparer/reviewer, status)
            ├── Basic information
            ├── Salary
            ├── House property
            ├── Other sources
            ├── Deductions (Chapter VI-A)
            ├── Taxes paid and credits
            ├── Regime and elections
            └── Computation and review
```

The hierarchy is navigational, not a new persistence model. Clients, taxpayer profiles, cases,
periods, income items, deductions, credits, elections, facts and snapshots already exist with their
own APIs; the workspace is a view over them.

**Routes.** `/cases/{caseId}` remains the case workspace. Tax-data sections become
`/cases/{caseId}/{section}` with a left section rail and a right summary rail. Section state is
addressable so a reviewer can link directly to a field; no sensitive values are placed in the URL.

## 3. Sections

Each section lists the existing API it consumes, what it writes, and its validation posture. Where no
API exists, the section is read-only or disabled with an explicit reason; the design does not invent
a write path.

| Section | Reads | Writes | Validation posture |
| --- | --- | --- | --- |
| Basic information | Client, taxpayer profile, case setup, period | Client/taxpayer profile via their own ETag APIs; case setup via `PUT /tax-cases/{caseId}/case-setup` | Identity format checks only; residence and citizenship are reference data, never self-certified tax conclusions |
| Salary | Income items (`headCode=SALARY`), confirmed facts, snapshot requirements | Income-item CRUD | Amounts as decimal strings; employer name free text; no allowance/ perquisite computation in this slice |
| House property (disabled this phase) | Income items (`headCode=HOUSE_PROPERTY`) | None in Phase 2 | Exists in the API, but the owner directive defers implementation until scope and legal requirements are approved; the section shows that reason and links to the decision |
| Other sources | Income items (`headCode=OTHER_SOURCES`) | Income-item CRUD | Interest and dividend-style inputs; no s.56 characterisation beyond the recorded category |
| Deductions | Deduction claims | Deduction-claim CRUD | Section code must be in the case's recorded set; cap and eligibility are evaluated by the engine at compute time, not in the form |
| Taxes paid and credits | Tax credits | Tax-credit CRUD | Credit type must be a released type; TDS claims link to evidence where available but are not "verified" by the form |
| Regime and elections | Case `selectedRegimeCode` (display only), tax elections, facts | Election CRUD only (§14 D2) | The form records the election; it never decides which regime applies. Applicability is the engine's release-driven resolution |
| Computation and review | Calculation runs, trace, approvals | Run/approval APIs (existing) | PREVIEW labelled `NOT A TAX RESULT`; liability fields absent when interest is unverified |

Every write is a full, ETag-guarded resource update or create; there is no partial "save the section"
endpoint that infers values.

## 4. Interaction architecture

- **Forms:** React Hook Form with Zod resolvers per section; one resolver per section schema, composed
  from the generated API types. Zod messages are plain language ("Enter the gross salary as a number,
  for example 1200000.00"), never a rule citation.
- **Money:** inputs and outputs are decimal strings end to end. The form rejects more than two decimal
  places and locale separators; no `Number()` for tax amounts.
- **State:** server data via TanStack Query where caching helps; section drafts live in React Hook Form
  state. Zustand remains limited to ephemeral wizard state. No `localStorage` or `sessionStorage`.
- **Keyboard:** `Alt+1..8` jumps sections, `Ctrl/Cmd+Enter` saves the section, `Esc` cancels an edit,
  focus moves to the first invalid field on failed submit, and a "Save and next" action preserves
  cursor position. Focus order follows reading order; no keyboard trap.
- **Density:** one screen per section with progressive disclosure; the summary rail is always visible
  on desktop and collapses on narrow viewports.

## 5. Autosave and conflict handling

- Case and profile updates use `If-Match` with the current ETag; a 412 shows "This record changed in
  another tab or by another user", offers reload and preserves the unsaved draft in memory.
- Autosave is explicit-save first. Draft autosave (debounced 1.5 s) is permitted only for new-item
  forms; it never creates a record until the preparer chooses Save, and it never writes to browser
  storage. A visible "unsaved changes" badge is required.
- A 409 lock (approved/locked case) is terminal for editing: the form becomes read-only with the
  reason shown.
- Snapshot creation remains explicit; the workspace never snapshots silently.

## 6. Validation and provenance

- **Field validation:** type, format, decimal precision, required-for-readiness. No statutory
  thresholds are asserted in the form.
- **Section readiness:** each section reports `not started`, `incomplete`, `complete for preparation`
  or `blocked by data`. This is a data-completeness signal only.
- **Provenance:** every amount shows its origin — manual entry, confirmed extracted fact, or
  imported — with actor and timestamp. Extracted facts remain proposals until a preparer confirms
  them (R12); the workspace links to the review screen instead of copying values silently.
- **No invented deadlines or document lists.** Due dates come from released period data; a missing
  release shows "not published" rather than a guessed date.

## 7. Persistent tax summary

The right rail shows: total income before deductions, deductions claimed, tax before credits, credits,
interest status and payable/refund — but only where the current run supports it.

- When a run is PREVIEW, the rail carries `NOT A TAX RESULT` and the run mode.
- When `output.interest.status !== 'COMPUTED'`, interest, gross liability, credits applied and
  payable/refund show "not asserted: interest unverified" and a link to the trace. They are never
  rendered as zero.
- The rail never shows a number that the selected run's output does not contain; it does not
  recompute client-side.

## 8. Readiness

Three independent dimensions remain, as built in increment 5:

1. **Preparation readiness** — the eight workflow sections above.
2. **Tax-data readiness** — snapshot completeness, confirmed facts, reconciliation outcomes and
   document processing.
3. **Approval readiness** — the latest live run and its decision.

Rules: readiness is never inferred from case status or document upload; a rejection is a blocker;
interest-unverified is a blocker for a final claim but not for preparation; every missing item links
to the section that resolves it.

## 9. Acceptance criteria (for implementation)

1. Each of the eight sections is reachable, keyboard-operable and saves through its existing API with
   ETag protection; a stale save produces 412 and a recoverable message.
2. No tax amount is computed in the browser; the summary renders only run output with decimal strings.
3. A PREVIEW run shows `NOT A TAX RESULT`; an unverified-interest run shows the not-asserted labels and
   no zero.
4. Election entry records the selected value and never changes the applied regime in the UI.
5. Extracted facts are not editable as if manual; they link to confirmation.
6. No `localStorage`/`sessionStorage` writes; browser tests assert this.
7. Readiness dimensions stay independent in tests, including a rejection and an unverified-interest
   case.

## 10. Open questions for the owner/CA reviewer

- Should the workspace allow editing a confirmed snapshot in place, or require a superseding snapshot?
  (Current API and R13 favour supersession.)
- Which election codes are user-visible for AY 2026-27? The form must not offer an election the
  release does not map.
- Is a per-section "prepared by" acknowledgement wanted before FINAL, or is case-level readiness
  sufficient?

## 11. Verified API reuse map (audit of 23 November 2026)

Sources: `api/openapi.yaml`, `apps/api/src/tax-inputs/tax-inputs.controller.ts`,
`apps/api/src/tax-inputs/tax-facts.controller.ts`, `apps/api/src/tax-cases/tax-cases.controller.ts`,
`apps/api/src/computations/computations.controller.ts`, `packages/application/src/tax-inputs.ts`.
All paths are under `/api/v1`.

| Section | Read | Write | Concurrency | Scope |
| --- | --- | --- | --- | --- |
| Basic information | `GET /clients/{clientId}`, `GET /clients/{clientId}/taxpayer-profile`, `GET /tax-periods`, `GET /tax-cases/{caseId}` | `PUT /clients/{clientId}/taxpayer-profile` (full replacement), `PUT /tax-cases/{caseId}/case-setup`, `PATCH /tax-cases/{caseId}` | Profile: `If-Match`, `"unrecorded"` on first write. Case: `If-Match` case `version`. | **Profile is client-level**; case and case-setup are period-specific |
| Salary | `GET /tax-cases/{caseId}/income-items` (no server filter; filter `headCode=SALARY` in the view) | `POST` create; `PATCH` merge-patch with `If-Match`; `DELETE` with `If-Match` | Create returns `ETag: "<version>"`; PATCH/DELETE require the item version and PATCH returns the new ETag | Case (return) |
| Other sources | Same collection, `headCode=OTHER_SOURCES` | Same | Same | Case |
| Deductions | `GET /deductions` | `POST`, `PATCH` (`If-Match`), `DELETE` (`If-Match`) | Per-item version | Case |
| Taxes paid and credits | `GET /tax-credits` | `POST`, `PATCH` (`If-Match`), `DELETE` (`If-Match`) | Per-item version | Case |
| Regime and elections | `GET /elections`; `selectedRegimeCode` on the case | `POST /elections`, `PATCH /elections/{id}` (`If-Match`); `PATCH /tax-cases/{caseId}` for `selectedRegimeCode` | Case version and election version | Case |
| Computation preview | `GET /input-snapshot-requirements`, `GET /input-snapshots`, `GET /calculations`, `GET /calculations/{runId}` | `POST /input-snapshots` (optional override), `POST /calculations` (PREVIEW) | Snapshot is immutable and hashed; run gets an `ETag` equal to its output hash | Case |
| Readiness / review | Documents, facts, reconciliations, firm members (existing) | none in this phase | — | Case |

Facts recorded by the API:

- `POST` on every tax-input collection ignores `If-Match`; the workspace must not pretend a create is
  an update of an earlier record.
- Only facts carry confirmation status (`PROPOSED`/`CONFIRMED`/`DISPUTED`). Income items, deductions,
  credits and elections carry no confirmation flag, so the workspace must not label a typed amount
  "confirmed".
- `GET` list endpoints return `{items, nextCursor: null}` today; the workspace loads the full set
  (bounded by the case size) and does not rely on pagination behaviour.
- No endpoint exposes rule-release metadata. `POST /calculations` requires `ruleReleaseCode`, and
  `TaxElectionInput.selectedValue` is an unconstrained JSON value. Phase 3 therefore needs one of the
  two options in §14 (decision D1).

### Snapshot and preview constraints discovered

1. `POST /input-snapshots` freezes **all** structured inputs (income, deductions, credits, elections)
   plus **CONFIRMED** facts only. It never includes proposals.
2. The snapshot is refused while completeness blockers exist unless the request carries
   `{override: {reason, token}}`, where `token` comes from `GET /input-snapshot-requirements` and
   becomes stale the moment inputs change.
3. `PREVIEW` is a property of the calculation run, not of the snapshot. A preview run is
   `mode: 'PREVIEW'` on a snapshot that may be incomplete; its output carries
   `disclaimer: 'NOT A TAX RESULT'` and is not approvable.
4. Interest that the release cannot compute is omitted from the output (`grossTaxLiability`,
   `taxCreditsAllowed`, `netPayableOrRefund` absent), with an `INTEREST_UNVERIFIED` warning.

Consequence for the UI: a "Preview" action must (a) show the current blockers, (b) collect an explicit
override reason if blockers exist, and (c) never flip a fact from `PROPOSED` to `CONFIRMED`. The reason,
token and resulting snapshot hash are displayed with the preview.

## 12. Dependencies and sequencing

```
Phase 2 (editable sections)  ──uses──▶  existing tax-input, profile, case UI APIs  (no schema change)
        │
        └─ prerequisites: section shell (task 99) → income/basic forms (100) → deductions/credits/
          elections (101). Each is independently shippable; no section waits on another.
        │
Phase 3 (preview)  ──needs──▶  snapshot override flow  +  release code/options source (§14 D1)
        │                      └─ no schema change if override flow is used
        │
Computation print  ──needs──▶  stored run output only (rendering is additive; blocked from
        │                      filing use until interest is verified and a statutory release exists)
        │
ITR adapter/export ──blocked by──▶ CA-approved form/schema/validation pairing (Gate A/B/C, C3)
        │
Multi-year ledger ──not on the critical path──▶ must not be pre-empted by Phase 2 data choices
```

Nothing in Phase 2 requires a migration: every write already has a resource and an ETag. Phase 3 also
requires no migration if the override reason is used; it does require the release-discovery decision
below. The adapter and multi-year work remain blocked as previously recorded.

## 13. Data-model implications

1. **Client-level vs period-specific.** Taxpayer profile fields (category, residential status,
   citizenship, representative flag) apply to every year of the client. The Basic information screen
   must state "applies to all tax years for this client", and editing must not imply a per-year
   override. Return data (income, deductions, credits, elections, case setup) stays on the case.
2. **No new balance fields.** Phase 2 writes reported facts only. Any future carry-forward or
   brought-forward number is a derived, separately confirmed record (see the multi-year design); the
   workspace must not gain a "brought forward" input.
3. **Per-record versions.** Autosave targets a single record version. Saving one income item cannot
   invalidate another item's edit, so the UI must not hold one case-wide edit token for item writes.
4. **Snapshot immutability.** Preview always creates a new snapshot. Nothing in the workspace may
   mutate a snapshot; a changed input produces a new snapshot hash and a new run.
5. **No silent confirmation.** Structured inputs have no confirmation state. Preview uses incomplete
   snapshots with a recorded override; facts remain proposals until the existing confirm endpoint is
   used deliberately.
6. **Provenance fields already exist.** `sourceReference`, `sourceDocumentId`, `details` are accepted
   by every input schema. Manual entry records `sourceReference` such as "manual entry by <user>" in
   the form, and the server audit trail supplies actor and time. No new columns are needed.

## 14. Unresolved decisions

| ID | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| D1 | How the workspace learns the engineering release code and the election codes/values it offers | (a) add a read-only rule-release summary endpoint; (b) pin the engineering release code and `REGIME_PREFERENCE` values in one web module | **(a)** — a single `GET /rule-releases?framework=` returning code, kind, framework, status, label, statutory flag, effective range and election definitions; it keeps R10 pinning server-side and never exposes rule parameters. (a) is implemented for release identity and election values (increment 3); (b) is rejected. |
| D2 | Which write path records the regime choice | Election record `REGIME_PREFERENCE`, case field `selectedRegimeCode`, or both | **Election record only**; display the case field read-only to avoid `REGIME_ELECTION_CONFLICT`. The election carries source reference and evidence; the case field does not. Implemented in increment 4. |
| D3 | Deduction `provisionCode` input | Free text, or a fixed list | Free text with format validation in this phase; a released list only when rule metadata exposes it. No caps or eligibility logic in the form. The API format requires a leading letter, so 80C is entered as `SEC_80C` until a canonical release list exists (observed in increment 2). |
| D4 | Preview blockers | Require override reason, or block preview entirely when incomplete | **Override with a mandatory reason** (the API already records the token and reason). Blocking would make preview useless mid-entry; silent preview would hide incompleteness. |
| D5 | Section readiness granularity | Per-field, per-section, per-case | Per-section with a count of unresolved items; the three readiness dimensions from §8 stay independent. |
| D6 | Edit scope while `READY_FOR_REVIEW`/`UNDER_REVIEW` | Lock at review, or allow edits with invalidation | Follow the server: no 409 at review, but any edit changes the snapshot and therefore invalidates preview/approval. Show a warning banner when edits occur after a run exists. |
| D7 | Where election values are validated | (a) client-side only against the release metadata; (b) the server resolves the release definitions from the case framework and period and rejects anything the release does not declare | **(b)** — the client may suggest values, but only the server-resolved definitions decide what is accepted; unknown codes/values and out-of-period dates are 422 field errors, one active election per code is enforced in the service and by a unique index, and statutory eligibility stays with the engine. Implemented in increment 5. |
| D8 | How edits inside a schedule are saved | (a) explicit save only; (b) client-side draft storage with periodic upload; (c) debounced saving through the existing versioned `PATCH` | **(c)** — each schedule keeps the server as the only draft store: a change waits about 800 ms for the typing to settle, then sends a merge-patch computed from the last saved values with the item's current `If-Match`; the form reports pending, saving, saved-at-version, invalid and 412/409 states, serialises saves so they cannot race, and asks the browser to confirm on unload while a change is unsaved. No `localStorage`/`sessionStorage`, no new endpoint, no background sync beyond the open form. Implemented for salary in increment 6. |

None of D1–D8 changes tax logic, releases or CA gates; they are engineering decisions for this phase.
