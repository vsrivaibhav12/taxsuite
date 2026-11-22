# Computation print, ITR-1 JSON export and manual filing — technical design

**Status:** design only. No statutory JSON output, adapter or filing tracker may be implemented until
the schema/validation pairing is confirmed and the CA reviewer approves the exact release (R4, R5,
R10, R11). **Date:** 22 November 2026.

## 1. Scope

This design covers four related capabilities, kept deliberately separate:

1. A computation print for internal review (not a statutory form).
2. An internal-model → official ITR-1 JSON adapter.
3. Structural and business-rule validation against the pinned official artefacts.
4. A maker-checker approval and hash that survives export, plus a manual filing tracker.

It does not cover ERI or portal submission. Filing is a manual export plus user submission (R11,
R14).

## 2. Computation print

**Purpose:** a reviewable, reproducible artefact that a preparer and reviewer can read together.

- Rendered from the stored calculation run, not recomputed at print time. It carries run id, case id,
  snapshot hash, release code and hash, engine version, computation mode, `computedAt`, and the result
  status.
- Contains: input summary, every trace line with legal provision and source ids, warnings and
  blockers, credits and interest status, and a decision history.
- Labelling: PREVIEW prints `NOT A TAX RESULT` on every page; FINAL with interest unverified prints
  "interest not computed" and omits liability figures rather than showing zero; engineering releases
  print `ENGINEERING ACKNOWLEDGEMENT - NOT A TAX RESULT`.
- Not a substitute for the statutory form and never labelled as a return.
- Output: server-rendered HTML and a PDF variant served `inline`; the existing document boundary and
  download controls apply. No client data leaves the machine.

## 3. Internal model → official JSON adapter

**Boundary (R5).** The engine produces a framework-neutral computed facts model. The adapter maps that
model to one exact official schema. No engine function may depend on a JSON property name, and no
adapter may compute tax.

Contract:

- `mapComputationToItr1(computation, schemaPin, mappingRelease)` returns either a candidate JSON
  document plus a coverage report, or a hard failure listing unmapped and unsupported facts.
- Every mapping entry declares: source model path, target schema path, fixed value or transform,
  cardinality, and the legal/form instruction that requires it.
- Unmapped required fields are failures, never defaults. Unsupported material facts (for example an
  income head the adapter does not carry) block export.
- Values are decimal strings or schema-defined enumerations; no locale formatting, no floats.

**Pinning (R10).** Each export package records: schema id, release label, official URL, retrieval
date, SHA-256, validation-document release and hash, mapping release id, and the computation run and
snapshot hashes. The literal string `latest` is rejected at runtime.

**Current blocker.** The AY 2026-27 form, schema V1.1 and validation V1.0 are independently versioned;
the four-artefact pairing (form, schema, validation, utility) is unconfirmed. The schema's embedded
version text says `Ver1.0` while the file is labelled V1.1. The adapter must not be written against
this combination until the CA reviewer approves it (LSR-ITR1-07, LSR-ITR1-08).

## 4. Validation

Two independent layers:

- **Structural:** AJV against the exact pinned draft-04 schema. Failures are schema paths and messages,
  shown as blockers.
- **Business rules:** transcribed from the official validation document into a versioned rule set,
  each rule carrying its document reference. A business rule may not override the schema or the law;
  conflicts are escalated (R4).

An export is only produced when both layers pass. Validation results are stored with the export
record. A schema or validation release change produces a new package; nothing is updated in place.

## 5. Maker-checker versus export hash

- Approval binds: case id, run id, snapshot id and hash, release code and hash, output hash, approver,
  MFA state, note and time (existing mechanism).
- The **return package hash** is computed over the exact export bytes plus the schema/validation/mapping
  pins. It is stored, not recomputed from a mutable object.
- An export is only valid when it references an active approval whose output hash equals the run's
  output hash **and** whose package hash matches the export bytes.
- Any payload change (mapping release, schema pin, facts, elections) invalidates the approval. A new
  export requires a new approval; there is no "approve once, export anything" path.
- The reviewer decision for the return package is distinct from the engineering acknowledgement; the
  latter can never satisfy a statutory export gate.

## 6. Manual filing tracker

**Reconciliation (23 November 2026).** The published contract and the initial schema already define
the tracker; the design must use them rather than invent states. `filing_status` is
`NOT_SUBMITTED | SUBMITTED | VERIFICATION_PENDING | VERIFIED | PROCESSED | DEFECTIVE | REJECTED |
UNKNOWN` (`database/001_initial_schema.sql`), and `POST /return-packages/{packageId}/filing-records`
accepts `MANUAL_PORTAL` records only.

Mapping from the earlier sketch:

| Design step | Stored as | Notes |
| --- | --- | --- |
| Prepared | `return_packages` row with `approval_status`, `validation_status`, no filing record | The package exists; nothing was filed |
| Exported | Package downloaded; still no filing record, or a `NOT_SUBMITTED` record | The download itself is the evidence; no separate state is needed |
| Submitted manually | `filing_status = SUBMITTED`, `submittedAt` | The user states they filed on the portal; the platform did not observe it |
| Acknowledged | `filing_status = VERIFICATION_PENDING`, `acknowledgementNumber` | The user enters the portal acknowledgement |
| Verified | `filing_status = VERIFIED`, `verifiedAt` | The user confirms the acknowledgement matches the package |
| Portal outcome | `PROCESSED`, `DEFECTIVE`, `REJECTED`, `UNKNOWN` | Recorded from the portal; `UNKNOWN` is an honest terminal state |
| Cancelled | Not in the contract | Do not invent it; a withdrawn package is a package version superseded before filing |

- Each record carries actor and timestamp; records are append-only and the latest state is derived.
- The tracker never automates a portal action, never stores portal credentials and never claims a
  submission it did not receive from the user (R11, R14).
- Filing status is separate from computation approval and from preparation readiness.

## 7. Implementation gates and sequence

1. **Gate A — legal/form scope:** CA-approved ITR-1 field subset and mapping intent for the slice.
2. **Gate B — artefact pairing:** confirmed form + schema + validation + utility release with hashes
   recorded in one release record; `activation_allowed` set true by the CA reviewer.
3. **Gate C — fixtures:** at least one CA-approved golden case whose expected JSON is independently
   derived.
4. Only then: mapping contract, adapter skeleton, structural validation wiring, package hash, print
   template and tracker states.

Until Gate B, the adapter registry stays empty and export returns "no approved schema release".

## 8. Acceptance criteria (future implementation)

1. A FINAL run with an approved release produces a package whose hash is stable across identical
   exports.
2. Changing any pinned artefact or input changes the package hash and invalidates the approval.
3. Schema and business-rule failures block export with actionable messages.
4. The print artefact is reproducible from stored run data and carries all hashes and labels.
5. No export is possible from a PREVIEW run, an engineering release or an unverified-interest run.
6. The tracker records manual submission and acknowledgement without any network call to a portal.

## 9. Non-goals

No ERI integration, no portal automation, no OCR, no ITR-2/3/4 adapters, no invented mapping, and no
claim that an export has been filed.

## 10. Contract and schema audit (23 November 2026)

The export and filing surface is **already contracted and already schematised**, but not implemented:

- `api/openapi.yaml` publishes `POST /tax-cases/{caseId}/return-packages` (requires `Idempotency-Key`,
  `calculationRunId`, `schemaReleaseId`, `adapterReleaseId`), `GET /return-packages/{packageId}`,
  `POST /return-packages/{packageId}/validate`, `POST /return-packages/{packageId}/approve`,
  `GET /return-packages/{packageId}/download` and `POST /return-packages/{packageId}/filing-records`.
- `database/001_initial_schema.sql` creates `return_packages` (payload JSON or object key, payload
  SHA-256, validation and approval status, lock), `return_validation_runs`, `return_approvals`,
  `filing_records`, `form_schema_releases` and `adapter_releases` (`status` includes `APPROVED`).
  RLS exists for all of them.
- No controller, service or adapter implements any of this. `apps/api/src` has no `returns` module;
  the design must not assume working endpoints.

Implications:

1. Gate B is expressed as rows in `form_schema_releases` and `adapter_releases` with `APPROVED`
   status; `createReturnPackage` cannot run without them.
2. The package hash and approval binding already have columns; the design only has to populate them
   correctly.
3. The published tracker states replace the earlier sketch (§6).
4. The OpenAPI contract has gaps that would need contract changes before implementation: no
   computation-print endpoint, no list of packages for a case, no release-registry read endpoint, and
   no endpoint for schema/adapter release metadata. Each is additive and should be raised with the
   owner before coding, not invented in the service.

## 11. API reuse map and dependencies

| Capability | Reuse | Status |
| --- | --- | --- |
| Print input data | `GET /tax-cases/{caseId}/calculations/{runId}` (output, trace, warnings, hashes) | Implemented |
| Approval binding | Existing calculation approvals (`/calculations/{runId}/approvals`) | Implemented |
| Package lifecycle | Return-package paths above | Contracted, not implemented |
| Filing records | `filing-records` path above | Contracted, not implemented |
| Release pairing | `form_schema_releases`, `adapter_releases` tables | Schematised, no service |

Dependencies:

```
Statutory run (FINAL, approved release)
   + CA-approved form/schema/validation pairing (Gate A/B)   ──▶ adapter may be written
   + 5 CA golden cases with independently derived expected JSON (Gate C)
                                                              ──▶ export may be enabled
Workspace data completeness (Phase 2/3)                       ──▶ a FINAL run has inputs to export
Multi-year ledger                                             ──▶ not required for the ITR-1 slice
```

The print artefact is the only part not blocked by Gate B; it renders stored run data and is already
labelled non-statutory. Even so, it must not be presented as a filing document until interest is
verified and the run is statutory.

## 12. Data-model implications

- No new tables are needed for the first slice; the existing four tables plus the two release tables
  carry it. Additive columns are allowed only if validation needs to record per-rule outcomes.
- Payload storage: the scheme allows `payload_json` or `payload_object_key`. Choose object storage for
  the bytes and keep the hash in the row, so the download path cannot drift from the approved bytes.
- `package_version` is unique per case; a new export after any change creates version N+1 and leaves
  version N immutable.
- `return_approvals` already stores `payload_sha256`; the service must verify it against the stored
  package before download, and against the calculation run's output hash at creation.
- `filing_records` is append-only; the current status is the latest row, not a mutated column.
- RLS already derives access through `return_packages → tax_cases → firm`; new service queries must
  stay within that chain and not add a firm column that could disagree.

## 13. Unresolved decisions

| ID | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| X1 | Print delivery | Server-rendered HTML only, HTML + PDF, or PDF only | HTML first (no new rendering dependency); PDF when the CA approves the print layout. |
| X2 | Payload storage | JSONB column or object storage | Object storage keyed by package id; hash and keys in the row. |
| X3 | Adapter release granularity | One adapter per form, or per form + field subset | Per form + declared coverage; an unmapped required field fails the export. |
| X4 | Business-rule transcription | Machine-readable rule set, or code with document references | Versioned rule set with document references; code only where the document is procedural. |
| X5 | Who may download | Any reviewer, or only the approver | Reviewer with `package:approve`; the download is an auditable event. |
| X6 | Package list endpoint | Add `GET /tax-cases/{caseId}/return-packages` now, or later | Add when the first adapter is implemented; do not pre-build UI against a missing path. |

None of X1–X6 changes a tax rule, a release gate or a CA approval requirement.
