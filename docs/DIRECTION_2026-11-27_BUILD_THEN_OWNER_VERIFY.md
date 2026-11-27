# Direction reset — build everything, then owner verifies (27 November 2026)

**Decided by the owner on 2026-11-27. Supersedes every earlier instruction that makes CA review, CA approval, CA-verified fixtures or "Gate A/B/C" a precondition for building, computing or exporting.**

## 1. New operating model

1. Engineering builds every module end to end (computation, schedules, ITR adapters, JSON export, imports, reconciliation, workspace). Nothing waits for a CA.
2. The owner verifies and tests each module afterwards and records the result in the **Verification Register** (`docs/VERIFICATION_REGISTER.md`).
3. Approval states that named a CA (`CA_REVIEW_PENDING`, "CA-approved", "CA sign-off", Gates A/B/C) are removed from blocking logic. Where an audit trail is still useful it records the *owner* as verifier.
4. No one is to treat output as legally verified until the owner marks that module `VERIFIED` in the register.

## 2. Rules R1–R15: what changes

| Rule | Status | New wording |
|---|---|---|
| R1 Source-first | **Kept** | Still cite Act/Rules/notification/form/schema for every rule. Citations are how the owner verifies. |
| R2 No legal guessing | **Changed** | If an exact source is missing or ambiguous, build from the best available law, tag the rule `ASSUMPTION` and add it to the Assumption Register. Do not silently guess, and do not stop the build. |
| R3 Frameworks | **Kept** | AY 2026-27 under the 1961 Act; TY 2026-27 under the 2025 Act. Never mix. |
| R4 Primary law prevails | **Changed** | Law/schema conflicts are logged in the Assumption Register instead of blocking release. |
| R5 Separation | **Kept** | Domain/calculation independent of form serialisation. |
| R6 Determinism | **Kept** | Pure, decimal-only engine. |
| R7 Effective-dated rules | **Kept, relaxed** | Metadata, effective dates, source hash and release ID stay. The `reviewer approval` field becomes `owner verification` (optional until verified). Released rules stay immutable; changes are new releases. |
| R8 Traceability | **Kept** | Every material output has a trace. |
| R9 Golden tests | **Changed** | Unit tests, edge cases and regression fixtures stay. Expected results are engineering-derived and marked `owner_verified: false` until the owner confirms; no CA required. |
| R10 Schema pinning | **Kept** | Pin schema ID, version, URL, SHA-256. Never `latest`. |
| R11 Filing safety | **Kept** | Manual filing with JSON export and user-driven portal submission. ERI stays disabled (no credentials/specs exist, independent of CA review). |
| R12 Extraction is not truth | **Kept** | Preparer confirms OCR/AI/AIS facts before computation. |
| R13 Maker-checker | **Kept, owner as checker** | Approval is against a payload hash; any change invalidates it. |
| R14 No irreversible automation | **Kept** | No submit, e-verify, client-data change or credential transmission without explicit user action. |
| R15 Scope | **Kept** | DPDP out of scope; baseline security stays. |

## 3. Old decisions re-examined

| Old decision | Verdict |
|---|---|
| Wait for CA answers Q1–Q20 before Phase 9B (salary) | **Drop the wait.** Build from sources; each unresolved question becomes an `ASSUMPTION` entry. |
| ITR-4 presumptive: no code until Q21–Q28 and golden cases | **Drop the wait.** Build it. Q21–Q28 become assumptions. |
| Salary baseline freeze (5d24026, `CA_REVIEW_PENDING`) | **Lift the freeze.** Keep it as a regression baseline only. |
| Draft never exportable while Gates A/B/C are open | **Remove gates.** Export is allowed; every export carries an `UNVERIFIED` marker until the module is owner-verified. |
| LEGAL-005 statutory interest blocked pending legal sources | **Unblock.** Build from available law as `ASSUMPTION`. |
| Capital gains, house property, losses, PGBP out of scope | **Re-open.** Build, after ITR-1/ITR-4. |
| ERI integration disabled | **Unchanged.** Blocked by credentials and specs, not by CA. |
| GitHub/off-machine remote: never push without approval | **Unchanged.** |
| Backup/restore OPS-001, final gates report #53, CA golden intake #52 | **Re-open.** #52 becomes engineering fixtures plus owner verification; #53 becomes the Verification Register. |
| "Stop: more workspace polish, more statutory docs, new import formats" | **Lifted.** Superseded by build-everything. |
| Raw portal AIS/26AS/prefill files rejected until CA-reviewed mapping | **Unchanged for now.** Build mappings from public format knowledge as `ASSUMPTION`; owner supplies real samples when testing. |
| Delivery discipline (separate increments, unit + API + Playwright tests, `pnpm verify`, local commit) | **Unchanged.** |
| Node 22.12.0/24 untested | **Still open**, independent of CA. |
| Embedded Postgres only; no Docker/Redis/MinIO | **Unchanged.** |

## 4. Engineering work to implement this

1. Rename and relax approval states in rule metadata schema, fixture manifest schema and validators (`validate:rules`, `validate:fixtures`); regenerate types.
2. Remove Gate A/B/C blockers in `apps/api/src/returns/*` and the web return-draft views; replace with an `UNVERIFIED` export marker.
3. Add the Assumption Register and Verification Register, and surface them in the control plane.
4. Update `PROJECT_STATUS.md`, `BACKLOG_RECONCILIATION.md` and `docs/backlog.csv`; `pnpm check:backlog` counts change.
5. Then build in this order: persisted return packages, payload-hash approval, ITR-1 export with AJV validation, ITR-4 presumptive, employer-TAN matching, statutory interest, house property, losses, capital gains.

Every step keeps the delivery discipline: tests, `pnpm verify`, separate local commit.
