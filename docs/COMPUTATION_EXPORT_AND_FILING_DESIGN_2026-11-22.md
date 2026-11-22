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

States, each with actor and timestamp:

```
PREPARED → EXPORTED → SUBMITTED_MANUALLY → ACKNOWLEDGED → VERIFIED
                             ↘ CANCELLED
```

- `EXPORTED` records the package hash and file name.
- `SUBMITTED_MANUALLY` records that a user submitted the file on the official portal; the platform
  does not perform or observe the submission.
- `ACKNOWLEDGED` records the portal acknowledgement reference the user enters.
- `VERIFIED` records a user confirmation that the acknowledgement matches the package.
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
