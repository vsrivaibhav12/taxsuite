# First ITR-1 vertical slice — implementation plan

Status: **plan only. No production tax provision is implemented.**  
Scope: one eligible ITR-1 case for AY 2026-27 (income FY 2025-26), under the Income-tax Act, 1961 and Income-tax Rules, 1962.  
Path: Client → Tax Case → Data Collection → Reconciliation → Tax Computation → Regime Comparison → ITR Mapping → Official Validation → CA Review → JSON Export.

This plan starts only after the legal-source gates in `knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR-1_LEGAL_SOURCE_MATRIX.md` are closed. ITR-2 capital-gains work is explicitly out of scope until this slice passes acceptance.

## 1. What "the slice works" means

The slice is accepted only when one synthetic, CA-verified fixture traverses the full path and produces a byte-reproducible JSON package with a tamper-evident approval:

1. A firm user creates a client and an AY 2026-27 case; another firm cannot see either record through any API or SQL path.
2. Documents are uploaded through server-issued intents, hashed and queued for processing; a failed job retries within bounds and then dead-letters visibly.
3. Extracted or imported facts remain proposals until a preparer confirms them with provenance (R12).
4. Reconciliation produces matched/mismatched/missing results with reviewer resolution.
5. Computation uses only confirmed facts, decimal arithmetic and an approved, effective-dated rule release, and emits a trace line for every material output (R6, R8).
6. Regime comparison shows both regimes with the same confirmed inputs and names every assumption.
7. The ITR-1 adapter maps the computed result to the exact pinned schema release; official validation runs against the archived schema.
8. A reviewer other than the preparer approves the exact payload hash; any later change invalidates approval (R13).
9. JSON export is reproducible byte-for-byte from the recorded inputs, rule release, adapter and schema (R10).
10. All automated tests pass in CI, and the CA reviewer has signed the expected result.

## 2. Stage plan

The `Backlog` column lists the tickets whose acceptance criteria this stage must satisfy. A stage is not complete because code exists; it is complete when its exit evidence is recorded.

| # | Stage | Backlog | Build work | Exit evidence |
| --- | --- | --- | --- | --- |
| 1 | Identity, client and case | SEC-001, SEC-002, CASE-001, CASE-002, CASE-003, WF-001A/B | Provider-neutral auth guard (fails closed), firm membership, client and case APIs, period registry, case transition table, server-saved draft | API integration tests for CRUD and transition rules; cross-firm 403/404 tests through HTTP; RLS still enforced underneath |
| 2 | Collection | DOC-001, DOC-002, JOB-001, WF-002, IMP-001, IMP-002 | Object-storage adapter, upload intent persistence, job submission and processing, document checklist, prefill import, Form 16 parser for agreed layouts | Upload → hash → job → extraction records; idempotent retry test; no raw PAN in fixtures; failed jobs dead-letter |
| 3 | Facts and reconciliation | DOC-003, DOC-004, REC-001, REC-002, WF-003 | Extractor registry and one approved parser, fact review, generic reconciliation, TDS credit matching, clarification queue | Proposed facts require confirmation; reconciliation outcomes link to tax facts; reviewer-resolution tests |
| 4 | Computation | RULE-001, RULE-002, TAX-002, TAX-003A, TAX-003B, TAX-005A, TAX-005B, TAX-007A, TAX-007B, TAX-008A, TAX-008B | Rule release registry with source manifest and approval, snapshot assembler, salary, house property, other sources, deductions, regime comparison, rebate/cess, credits and interest | Only after legal gates; trace-complete deterministic output; boundary and golden tests against CA-approved results |
| 5 | ITR mapping and validation | ITR-001, ITR-002A, ITR-003 | Schema release catalogue, ITR-1 adapter pinned to form/schema/validation/utility, AJV draft-04 validation, cross-schedule checks | Adapter fixtures, official schema validation, mapped-field matrix, schema-change document reviewed |
| 6 | Review and export | REV-001, ITR-004, FILE-001 | Maker-checker approval, payload lock, reproducible export, manual filing tracker (no credentials) | Reviewer-blocked self-approval test; approval invalidated on payload change; export hash stable across runs |
| 7 | End-to-end | QA-003, QA-002, OPS-002 | Full workflow test, regression snapshots, worker health and correlation | One command runs the accepted fixture end to end; CI green |

## 3. Current readiness

> Dated snapshot (15 November 2026), retained as planning evidence. Current readiness is in
> `docs/PROJECT_STATUS.md`; the gaps named below have since been closed, except the legal,
> CA-approval and golden-case items.

| Capability | State on 15 Nov 2026 | What is missing |
| --- | --- | --- |
| PostgreSQL schema and migrations | Applied to real PostgreSQL 16.15 (34 tables, plus RLS migration) | API repositories, reset drill, CI database |
| Tenant isolation | RLS forced and tested at SQL level | Enforcement through authenticated API requests |
| Error and correlation contract | Implemented and contract-tested | Job correlation wiring |
| Money, trace, rule routing | Implemented with tests, no tax provisions | Approved rule releases and CA fixtures |
| Auth and RBAC | Interfaces, matrix and approval model implemented | Owner provider decision; API guard; approved matrix |
| Uploads and jobs | Intent, key, verification and lifecycle logic tested | Persistence, storage adapter, BullMQ integration |
| Extraction | Interfaces, registry, evidence guard | No production parser; review UI |
| ITR-1 sources | Form, schema and validation archived and hashed | Act/Rules/FA 2025 blocked; schema-change PDF; release pairing |
| Golden cases | Template, validator and secure import CLI | 0 of 25 cases; no CA-verified expected results |
| Client, case, workflow UI | Database tables only | All APIs and UI |

## 4. Hard gates

| Gate | Owner | Cannot proceed past until |
| --- | --- | --- |
| G1 — Identity | Project owner | An authentication provider is chosen and the RBAC matrix is approved; until then the API exposes health only. |
| G2 — Legal sources | CA reviewer / owner | Act 1961, Finance Act 2025, Rules 1962 and the ITR-1 change document are obtained through permitted channels and approved. |
| G3 — Schema pairing | Tech lead + CA reviewer | FORM ITR-1, schema V1.1, validation release and utility version are confirmed as one release and hashed. |
| G4 — Golden evidence | CA reviewer | At least five ITR-1 cases are anonymised, imported and CA-verified, of which at least one covers each scheduled head and one boundary condition. |
| G5 — Approval model | CA reviewer | The proposed maker-checker rules (no self-approval, payload-hash binding) are approved for firm use. |

G1, G2 and G4 are external to engineering. Until they close, stages 1 and 4 cannot pass acceptance; pure infrastructure work may continue but must not be described as a working tax workflow.

## 5. Acceptance test suite

| ID | Test | Level |
| --- | --- | --- |
| A1 | Create client/case as firm A; firm B receives 404 on read and update | API + DB |
| A2 | Invalid case transition is rejected and audited | API |
| A3 | Upload intent rejects wrong MIME, oversize and expired intent; key is server-controlled | Unit + API |
| A4 | Duplicate active document hash is rejected; failed document can be re-uploaded | API + DB |
| A5 | Job retries stop at `maxAttempts` and dead-letter with the last error | Unit + worker |
| A6 | Extracted fact cannot be confirmed without evidence and confidence | Unit + API |
| A7 | Reconciliation mismatch requires a resolution code and reviewer | API |
| A8 | Snapshot excludes unconfirmed facts and blocks on missing required facts | Unit |
| A9 | Same inputs and rule release produce identical computation and trace | Unit |
| A10 | Regime comparison names both regimes and the selected one | Unit |
| A11 | Adapter output validates against the archived ITR-1 schema | Integration |
| A12 | Preparer cannot approve; payload change invalidates approval | API + DB |
| A13 | Export is byte-identical on repeat and its hash matches the approved hash | Integration |
| A14 | Full workflow run from one command using the accepted fixture | E2E |

## 6. Testing and data rules

- Only synthetic or anonymised data enters the repository. The import CLI rejects PAN-like values and unsafe paths; PDFs still require manual review.
- Expected results come only from the CA reviewer. Engineering must never invent a fixture outcome to make a test pass.
- Every computation test pins the rule release ID and the legal sources it cites.
- Schema tests pin file name, release and SHA-256; `latest` is never used.
- A test that only exercises a mock is not evidence of runtime behaviour.

## 7. Non-goals for this slice

- ITR-2/3/4 adapters, capital gains beyond section 112A reporting, business or presumptive income.
- ERI submission, portal automation, credential storage or e-verification (R11, R14).
- Automated tax extraction described as production ready; only a reviewed parser for agreed layouts.
- New Act (2025) Tax Year 2026-27 workflow.
- DPDP-specific controls beyond baseline security (R15).

## 8. Sequence and reporting

1. Close G1 (provider decision) and G3 (release pairing); continue schema and contract work.
2. Build stage 1 with a test-only auth double, clearly labelled and never bound in production.
3. Close G2 and start stage 4 rule releases only when sources are approved.
4. Import and CA-verify fixtures as they arrive; do not wait for all 25 before testing the first.
5. Each stage reports: files changed, commands run, tests passed, tickets advanced, blockers and the next decision needed.

Tickets are marked Done only with acceptance evidence; this plan does not itself complete any ticket.
