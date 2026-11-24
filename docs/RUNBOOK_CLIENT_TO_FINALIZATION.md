# Runbook: one synthetic case, from client creation to review sign-off

Verified 2026-11-24 on Node 26.13.0 / pnpm 12.21.0: `pnpm verify` passed (restricted roles, every gate,
96 browser tests, 1 headed-only skip) and the journey below was run end to end against a live
`pnpm dev:auth` stack, in the browser pane and through `pnpm demo:journey -- --through-review`.

**Read this first.** Every number the tool shows is an **engineering test output, NOT A TAX RESULT**.
Only the release `ENGINE-TEST-NON-STATUTORY` exists; there is no statutory rule release, no
CA-approved golden case and no activated ITR schema. "Finalization" therefore means **reviewer
sign-off on a frozen, hash-bound review package**. Export and filing stay locked behind Gates A, B
and C (R11, R13, R14), and no real client data belongs in this stack (R12, R15).

## 1. Start

```powershell
pnpm install                 # once
pnpm dev:auth                # embedded PostgreSQL, migrations, seed, dev IdP, API, web
```

Open `http://127.0.0.1:3000/sign-in` (use `127.0.0.1`, not `localhost`: the OIDC redirect URIs are
registered for it). Stop with `node scripts/dev-auth.mjs down`, then `pnpm db:dev:down`.

| Account | Role | Use it for |
| --- | --- | --- |
| Dev Preparer | TAX_PREPARER | create the client and case, enter data, preview, freeze |
| Dev Reviewer | REVIEWER | decide the run, acknowledge the package |
| Dev Reviewer (no MFA) | REVIEWER | proves the MFA refusal (expect 403) |
| Dev Partner / Administrator / Auditor | PARTNER / ADMIN / AUDITOR | permission checks |

## 2. Fast route: let a script do the preparer's work

```powershell
pnpm demo:journey                      # stops after the engineering preview
pnpm demo:journey -- --through-review  # also records both reviewer decisions
```

It prints links to the case, run, ITR-1 draft, identity page and (with `--through-review`) the
package. It goes through the real API with real sessions and guards; it cannot bypass anything.

## 3. Manual route: do it yourself in the browser

**As Dev Preparer**

1. **Client and case.** Go to `/cases/new`. Choose *Create a new client master*, enter a display name
   (for example `Demo Client A`), then *Continue* through the six steps: profile (residential status
   `Resident`), period `FY2025-26`, reviewer `Dev Reviewer`, income types (Salary, Other sources),
   then *Create case*.
2. **Enter the data** in the case workspace:
   - *Salary and other sources* → *Add salary*: employer `Example Analytics Pvt Ltd`, gross salary
     `1500000.00`, source reference `Form 16 Part B`.
   - *Add other source* (optional): savings interest `12500.00`, fixed-deposit interest `31000.00`.
   - *Deductions (Chapter VI-A)* → section 80C, `150000.00`, evidence `Supported`.
   - *Taxes paid and TDS* → `100000.00`, deductor `Example Analytics Pvt Ltd`.
   - *Regime and elections* → `REGIME_PREFERENCE` = `OLD_REGIME`, effective from `2025-04-01`.
3. **Optional document route.** Upload a Form 16 PDF, then accept or correct each extracted fact. An
   extracted fact is only a proposal until you confirm it (R12). `pnpm demo:journey` generates a
   synthetic one you can reuse.
4. **Preview.** In *Calculation runs* choose *Prepare preview*, read the inputs summary, then
   *Create preview*. Open the run: it shows pinned hashes (snapshot, release, input, result) and the
   trace.
5. **Submit.** In *Case status* choose *Start collecting information*, advance to review, then
   *Submit for review* once the readiness cards say the preview is current.
6. **Return identity** (client page → *Return identity*): synthetic name, date of birth, address and a
   bank account. The ITR-1 draft shows remaining gaps instead of inventing values.
7. **ITR-1 draft and freeze.** From the run, open *View the ITR-1 review draft*, then
   *Freeze this draft for review*. The package records the exact payload hash.

**As Dev Reviewer** (sign out, sign in again)

8. Open the case from the reviewer queue on the dashboard, open the run, read the submitted inputs
   and trace, choose `APPROVED`, write a note, *Record approved*. The decision is bound to the
   snapshot, release and output hashes.
9. Open the frozen package and *Record review*. This acknowledges the exact payload hash. It is **not**
   a filing approval.

**Sign-off is complete** when the run shows `Active decision: APPROVED` and the package shows
`Acknowledged`. The package still reads `NOT FOR FILING` with four open reasons: the computation
basis is non-statutory, and Gates A (CA-approved field mapping), B (approved form and schema pairing)
and C (CA-approved golden case) are open.

## 4. Things worth trying to break

- Approve as the preparer: refused (403, maker-checker, R13).
- Change any schedule after approval: the approval is flagged and a new run supersedes it.
- Add a second employer: the run blocks and cannot be approved.
- Sign in as the no-MFA reviewer: refused until a second factor is present.
- Look for any export, download, submit or e-verify control on a package: none exists.

## 5. What this does and does not prove

| Proven here | Not provable yet |
| --- | --- |
| Client, case, schedules, snapshot, run, freeze and sign-off work together, with role separation and hash binding | That any figure is the correct tax. No statutory release or CA-approved expected result exists |
| Reviewer decisions are bound to exact hashes and invalidated by later changes | That the ITR-1 payload is accepted by the portal: the schema is a candidate |
| Gates stay closed and the UI says why | That the interpretation of law is right: the 20 CA questions are still unanswered |

## 6. To get from here to a real accuracy check

These need you or the CA; they cannot be delegated to the assistant (R2, R7, R9):

1. Download sources B-01 to B-09 manually from official hosts and record hash, IST timestamp and an
   identity check (`docs/statutory/AY2026-27/SOURCE_ACQUISITION_READINESS.md`, section 2).
2. A CA sitting to answer Q1 to Q20 (`docs/statutory/AY2026-27/CA_REVIEW_PACK.md`). Every
   interpretation in the pack is a drafter's proposal, not law.
3. Owner decision on a **non-production shadow release** so real cases can be compared without ever
   being exportable. Nothing like that exists today.
4. Only then: CA-approved golden fixtures from past returns and their 143(1) intimations.

## 7. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Every page stays on "Loading…" | Fixed 2026-11-24: Next 16 blocked `/_next/hmr` from `127.0.0.1` in dev mode. `apps/web/next.config.ts` now sets `allowedDevOrigins`. Restart `pnpm dev:auth` |
| Redirected to sign-in on every page | Use `127.0.0.1`, not `localhost` |
| `pnpm dev:auth` refuses a port | A previous stack is still up: `node scripts/dev-auth.mjs down` |
| Engine check fails at install | Default shell Node is below 22.12: put Node 26.13.0 first on `PATH` |
| `demo:journey` says the stack is not reachable | Start `pnpm dev:auth` first |
