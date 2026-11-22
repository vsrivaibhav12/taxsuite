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
for one case. It covers the ITR-1 slice only:

- basic information, salary, house property (up to two properties per the AY 2026-27 form scope),
  other sources, Chapter VI-A deductions, taxes paid and credits, regime and elections, and a
  computation/review view;
- keyboard-first data entry with plain-language validation;
- a persistent tax summary that never claims a statutory result.

**Not in scope:** ITR-2/3/4, capital gains, PGBP/presumptive, Tally or broker import, OCR, ERI or
portal automation, statutory computation, approved expected results.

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
| House property | Income items (`headCode=HOUSE_PROPERTY`) | Income-item CRUD | Property count and self-occupied flags are facts; deductions (s.24) are inputs only; no tax treatment is asserted |
| Other sources | Income items (`headCode=OTHER_SOURCES`) | Income-item CRUD | Interest and dividend-style inputs; no s.56 characterisation beyond the recorded category |
| Deductions | Deduction claims | Deduction-claim CRUD | Section code must be in the case's recorded set; cap and eligibility are evaluated by the engine at compute time, not in the form |
| Taxes paid and credits | Tax credits | Tax-credit CRUD | Credit type must be a released type; TDS claims link to evidence where available but are not "verified" by the form |
| Regime and elections | Case `selectedRegimeCode`, tax elections, facts | Election CRUD; case-field election with ETag | The form records the election; it never decides which regime applies. Applicability is the engine's release-driven resolution |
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
