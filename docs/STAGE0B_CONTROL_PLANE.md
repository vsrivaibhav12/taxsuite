# Stage 0B — Evidence and release control plane

Status: **implemented engineering workflow; Stage 0B remains blocked pending owner/CA evidence and OPS-001 completion.**  
Date: 2026-11-24  
Legal scope: no statutory tax parameter, tax rule, return adapter or filing workflow is added here.

## Purpose

Stage 0B turns the Stage 0A legal reconciliation into an operational control plane for two independent tracks:

- Track A: AY 2026-27 / Income-tax Act 1961.
- Track B: TY 2026-27 / Income-tax Act 2025.

It records immutable evidence, independent CA decisions, golden-case approvals and recovery-control evidence. It does not mark a release ready by inference.

## Implemented components

| Workstream | Implementation |
| --- | --- |
| Source Evidence Vault | `source_artifacts`, `POST/GET /control-plane/source-artifacts`, state transitions for archive, identity confirmation and CA confirmation. |
| CA Decision Register | `ca_decisions`, `ca_decision_sources`, `POST/GET /control-plane/ca-decisions`, independent answer/dispute workflow. |
| Golden Case Intake | `golden_case_intakes`, `POST/GET /control-plane/golden-cases`, independent expected-result recording and CA approval/rejection. |
| Release Readiness Dashboard | `GET /control-plane/readiness`, `/control` web screen and computed Stage 0B blockers. |
| OPS-001 Evidence Controls | `recovery_controls`, `GET/PATCH /control-plane/recovery-controls`, default controls and evidence-required passed state. |
| Browser Access | `/control`, linked from the session bar for administrator, partner and reviewer roles. |
| Contract | OpenAPI operations and generated `@taxsuite/api-client` types. |

## State and authority rules

### Source evidence

Allowed state order:

`RESEARCH_RETRIEVED → ARCHIVED → IDENTITY_CONFIRMED → CA_CONFIRMED`

A `SUPERSEDED` row is retained for history. A changed source is recorded as a new row with `supersedesArtifactId`; source bytes, hashes and identity metadata are not overwritten.

- Record/archive/identity confirmation: `ADMIN` or `PARTNER`.
- CA confirmation: `REVIEWER` or `PARTNER`.
- Read: every authenticated role through `audit:read`.

### CA decisions

- Create request: `ADMIN`, `PARTNER` or `TAX_PREPARER`.
- Answer/dispute: `REVIEWER` or `PARTNER`.
- The requester cannot answer or dispute their own question.
- An `ANSWERED` decision requires a rationale.

### Golden cases

- Create intake and record expected values: `ADMIN`, `PARTNER` or `TAX_PREPARER`.
- Approve/reject: `REVIEWER` or `PARTNER`.
- The submitter cannot approve their own intake.
- `CA_APPROVED` requires independently derived expected values and a payload hash.

### Recovery controls

- Update: `ADMIN` or `PARTNER`.
- `PASSED` requires an evidence reference.
- Defaults include off-machine repository recovery, database restore, object/document recovery, key recovery, audit preservation, runbook/RTO-RPO and the Node 22 PDF investigation.

## Database and isolation

Migration `014_stage0b_control_plane.sql` adds firm-scoped, forced-RLS tables. Runtime roles receive least-privilege DML grants; evidence rows carry optimistic version checks. Cross-firm access remains blocked by RLS and repository scoping.

## Current limitations

1. The control plane records recovery evidence but cannot perform owner-approved off-machine backups by itself.
2. No source artefact is promoted merely because it is recorded; CA confirmation remains explicit.
3. No golden-case intake is a QA fixture until it passes the separate fixture contract and release gates.
4. Stage 0B readiness is blocked until source evidence, CA decisions, five approved cases and recovery controls are complete.
5. No statutory computation or adapter activation is implied by any control-plane status.

## Verification

Final Stage 0B `pnpm verify` passed on Node.js `26.13.0` and pnpm `12.21.0`:

- Migration gate: migrations `001`–`014` applied; `014_stage0b_control_plane` discovered and applied in the disposable E2E database.
- Unit/integration gate: **834 tests passed, 1 skipped**.
- Browser gate: **96 tests passed, 1 skipped**; the skipped test is the headed-only PDF check.
- New coverage: 7 application service tests, 6 PostgreSQL/RLS API integration tests and 1 browser control-plane test.
- Final verifier result: `Verification passed: restricted-role migrations, gates and integration tests.`

## Node 22 PDF investigation

Result: **passed on Node 22.12.0 with the existing timeout unchanged.**

- Runtime: Node.js `22.12.0`, pnpm `12.21.0`.
- Scenario: headed-only Chrome PDF capture, `e2e/02-document-review.spec.ts`.
- Outcome: passed in **807 ms**; the PDF frame exposed `contentType: application/pdf`.
- Timeout handling: no test timeout, poll interval or browser limit was increased or relaxed.
- Separation: this result records only the Node 22 PDF scenario. It does not replace the separate Node 24/26 runtime-matrix records or the final full `pnpm verify` acceptance run.
- Control record: mark `NODE22_PDF_TIMEOUT` passed only when this evidence reference is entered by an authorised administrator or partner in the control plane.
