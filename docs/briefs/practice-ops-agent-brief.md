# Brief: Practice Ops module (agent C)

You are one of three agents working on SVMD TaxSuite in parallel. You own the **Practice Ops** drawer end to end: database, API, application service, canvas drawer and tests. Another agent owns Notices; the lead owns the inline return sheet. Stay inside your files.

## 0. Where you work

- Folder: `D:\Codes\Income Tax Tool-ops` (a git worktree). Branch: `feat/practice-ops`, cut from `main` at `5bf4787`.
- Never edit `D:\Codes\Income Tax Tool` (the main folder) or the notices worktree. Never push. Commit on your branch only, one commit per module slice.
- Dependencies are already installed. If `pnpm` complains, run `pnpm install --frozen-lockfile`.

## 1. Read first, in this order

1. `AGENTS.md` (rules R1–R15 are binding) and `apps/web/AGENTS.md` (Next.js 16: read `apps/web/node_modules/next/dist/docs/` before using any Next API).
2. `knowledge-base/11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md`, `DEFINITION_OF_DONE.md`.
3. `docs/design/03-single-canvas-luxury-redesign.md` (controlling UI spec), `docs/design/02-end-to-end-workspace-blueprint.md` **Module 12**, and `docs/design/01-winman-gap-and-domain-audit.md` §1.11.
4. The prototype drawer: `docs/design/prototype/modules.js`, search `registerDrawer('ops'` (about line 2482). Do not edit anything under `docs/design/prototype/`.
5. Repo patterns to copy: `database/015_capital_losses_concurrency_and_revisions.sql`, `packages/application/src/capital-losses.ts`, `apps/api/src/tax-inputs/capital-losses.controller.ts`, `apps/api/test/capital-losses.integration.test.ts`, `scripts/db-app-role.sql`, and `apps/web/src/app/cases/[caseId]/canvas/canvas-drawers.tsx`.

Before coding, post the AGENTS.md pre-coding report: (a) scope, (b) sources, (c) law framework and period, (d) schema version if relevant, (e) assumptions and unresolved questions. After coding, report files changed, tests run, limitations and CA review needed. Never claim a test ran if it did not.

## 2. What the prototype shows, and what you may build

The prototype Ops drawer has four parts. This is the decision for each:

| Prototype part | Decision | Why |
|---|---|---|
| **Billing & Fees** (client, engagement scope, invoice ref, fee, status, advance status) | **BUILD** | Pure firm workflow. No tax law. This is your main new storage. |
| **Registers: ITR filing register** (form, ack no, filing date, e-verify date, status) | **BUILD as a read model** | Filing records already exist (`/return-packages/{id}/filing-records`, migration 015 era). Join them with package and case; add no second source of truth. Acknowledgements are recorded manually (R11/R14). |
| **Registers: UDIN and tax-audit register** | **BUILD only the recorded list** (UDIN, form 3CB/3CD sign-off date, partner, client). **Do not build the "60 audit limit" meter.** | The ICAI limit is a professional-standards rule that needs a cited source. Raise it as `LEGAL_SOURCE_REQUIRED` in your report (R2). |
| **Advance Tax Q1–Q4 calendar** (15/45/75/100 %, shortfall) | **DO NOT BUILD** | The percentages and shortfall are statutory (ss.208–211, 234C). Needs a legal source and CA review (R1, R2). Show it as a disabled tab with the reason. |
| **Governance link** (rule-pack status, golden fixtures, backup readiness) | **BUILD as a read-only mirror** of the existing `GET /control-plane/readiness` | Endpoint exists. Show Track A and Track B separately (R3). Label engineering releases as PREVIEW (R7/R9). |
| **Zero-login client upload link** | **DO NOT BUILD** | It is an outward-facing, credential-less link to clients. Out of scope under R14/R15 until the owner approves an approved integration. Show disabled with the reason. |

Optional stretch, only if everything above is finished and verified: a read-only firm activity view over the existing append-only `audit_events` table.

Do not invent fields beyond the prototype and the blueprint. If a field would carry legal meaning, stop and ask the lead.

## 3. Hard constraints

- **R6:** amounts are decimal strings at the API (`DecimalString`) and `numeric` in PostgreSQL. No JavaScript floats. "Outstanding = billed - collected" must be computed in SQL or with `decimal.js`, never `Number`.
- **R11/R14:** nothing is sent, submitted, e-verified or transmitted. No client messaging, no portal contact, no email, no payment collection, no invoice generation or posting to any accounting system. Status fields record what a human did.
- **R15:** PANs are masked in any multi-client list. Use the same masked-PAN path the queue drawer uses.
- **Tenancy:** every table carries `firm_id` with composite foreign keys (firm/client/case where a case is referenced), matching the existing schema style. A user can only see their own firm's rows.
- **RBAC:** reuse the existing role model (`ADMIN`, `PARTNER`, `TAX_PREPARER`, `REVIEWER`, `AUDITOR`, `READ_ONLY`). Decide who may write billing (suggest `ADMIN`/`PARTNER`) and who may read, and state it in your report. `READ_ONLY` and `AUDITOR` never write.
- **Concurrency and audit:** every update uses `If-Match` with the row version, answers 412 on a stale version and never overwrites. Every write appends an `audit_events` row. Follow `capital-losses.ts`.
- **Migrations:** the file is `database/017_practice_ops.sql` (016 belongs to the Notices agent). SQL-first. Add grants for `taxsuite_app` and `taxsuite_worker` in `scripts/db-app-role.sql`; `pnpm verify` fails without them. Update `packages/database/test/schema.integration.test.ts` if it enumerates tables.
- Do not weaken R13: approvals and payload hashes are untouched by your module.

## 4. Deliverables

1. **Migration** `database/017_practice_ops.sql`: an engagement/fee table (client, optional case, scope text, invoice reference, quoted, billed, collected as `numeric(14,2)`, status enum, version, timestamps, created_by), and a UDIN register table if you build that part. Indexes, check constraints (amounts `>= 0`, `collected <= billed` only if you can justify it, otherwise validate in the service and say so).
2. **OpenAPI first**: append a clearly marked block to `api/openapi.yaml` (paths and schemas), then run `pnpm generate:api` and `pnpm validate:openapi`. Do not hand-write response types in the web app; use `@taxsuite/api-client`.
3. **Application service** `packages/application/src/practice-ops.ts` (+ export line in `packages/application/src/index.ts`) and **Nest controller** under `apps/api/src/practice-ops/`, registered in the app module. RBAC, If-Match, audit, problem-details errors.
4. **Read models**: ITR filing register (from filing records, packages, cases and clients, PAN masked) and the governance mirror (reuse the control-plane readiness service; no duplicate logic).
5. **Canvas drawer** `apps/web/src/app/cases/[caseId]/canvas/canvas-ops-drawer.tsx` with tabs: Billing & Fees, Registers, Governance. The Advance Tax tab and the client upload link appear disabled with their reasons. Match the existing canvas tokens (`canvas-chrome.css` classes; add a new `canvas-ops.css` if you need more). Hook it up with **one line** in `canvas-drawers.tsx` and flip `ops` to `ready: true` in `DRAWER_AVAILABILITY` (`apps/web/src/lib/canvas.ts`). Touch nothing else there.
6. **Tests**: unit tests for the service and for any pure formatting logic; an API integration test in `apps/api/test/practice-ops.integration.test.ts` covering RBAC, tenancy isolation, 412 on stale version, audit rows and decimal exactness; an e2e spec `e2e/19-ops.spec.ts` covering the drawer, disabled tabs with reasons, masked PANs and a billing edit round trip.

## 5. Files you own

New: `database/017_practice_ops.sql`, `packages/application/src/practice-ops.ts`, `apps/api/src/practice-ops/*`, `apps/api/test/practice-ops.integration.test.ts`, `apps/web/src/app/cases/[caseId]/canvas/canvas-ops-drawer.tsx`, `apps/web/src/lib/ops-*.ts` (+ tests), `e2e/19-ops.spec.ts`.

Shared, append-only edits: `api/openapi.yaml` (one marked block), `scripts/db-app-role.sql`, `packages/application/src/index.ts`, the API app module registration. One line each in `canvas-drawers.tsx` and `lib/canvas.ts`.

Do not touch: `canvas-sheet.tsx`, `canvas-workspace.tsx`, the rail, quick-entry files, the tax engine, rule files, or anything under `docs/design/prototype/`.

`packages/api-client/src/schema.ts` is generated. Regenerate it on your branch; the lead will regenerate again at merge time, so do not hand-resolve it.

## 6. Definition of done

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm build`, `pnpm validate:openapi` pass.
- `pnpm verify` passes on your branch with your new migration and e2e spec included.
- At 1366x768 and 1440x900 the drawer has no horizontal overflow, and Esc closes it.
- A final report to the lead listing: files changed, tests run with counts, anything you left out and why (Advance Tax calendar, client upload link, 60-limit meter), what needs CA review, and every place you touched a shared file.
