# Candidate fixture and specification correction plan — defects D2 and D3 (and D4)

Status: **APPLIED IN PHASE 9A.3 (see `SALARY_REVISION_LOG_9A3.md`).** Originally a plan only (Phase 9A.2, 23 November 2026); the sections below are kept as the approved-for-review design. Differences between the plan and what was done are listed in the revision log.
All 16 candidates (`candidate-fixtures/SAL-C01.json` to `SAL-C16.json`) remain `UNAPPROVED_CANDIDATE`; none is promoted; no
CA decision is filled in; no legal interpretation changes. This plan describes edits for a **later increment that is explicitly
authorised to touch the fixtures**. It does not authorise them.

## 1. Defects being corrected

| ID | Defect (as found by reading the files) | Where |
| --- | --- | --- |
| D2 | The government-employer fact is represented in three ways: specification 3.1 lists case-level `employerIsGovernment` with the note "Per employer (3.2)"; specification 3.2 holds per-employer `employerType` (`GOVERNMENT` \| `OTHER`); fixture SAL-C10 stores `taxpayer_facts.employer_is_central_or_state_government` at case level. | `SALARY_COMPUTATION_SPECIFICATION.md` lines 49 and 59; `SAL-C10.json` |
| D3a | `parameters_used` lists only the standard-deduction and the entertainment-allowance cap values; it omits `HRA` (metro, non-metro, rent-excess) and the 20% entertainment limb. | all fixtures that use them |
| D3b | `legal_provisions[].source_status` holds the constant `SEE_SALARY_LEGAL_SOURCE_REGISTER` rather than a per-provision verification status. | all fixtures |
| D3c | `computation_steps[]` carry no provision field (only `expected_output.lines[]` do). | all fixtures |
| D4 (new, found while preparing this plan) | **Parameter code mismatch.** Specification and proposed release manifest use `SAL.*` (`SAL.STANDARD_DEDUCTION.OLD`, `SAL.EA.CAP`, `SAL.EA.BASIC_PERCENT`, `SAL.HRA.*`); fixtures use `SALARY.STANDARD_DEDUCTION.OLD` and `SALARY.ENTERTAINMENT_ALLOWANCE.CAP`. The fixture line codes (`SALARY.INCOME`, ...) legitimately use `SALARY.`; only the **parameter** ids differ. | fixtures versus specification section 12 and manifest |

D4 is recorded here, not in `CA_REVIEW_PACK.md`, because changing that file was not authorised in this increment. The next
authorised increment should add D4 to the pack's defect table.

## 2. Design decisions to be approved before editing (for the CA/owner; none made here)

| # | Decision | Proposal (unapproved) | Rationale |
| --- | --- | --- | --- |
| P1 | One authoritative government-employer field | **Employer level**: `employers[].employer_type` with values `GOVERNMENT` or `OTHER`, matching specification 3.2 and the Form 16 evidence model. Remove the case-level `employerIsGovernment` row from specification 3.1 and the case-level `taxpayer_facts.employer_is_central_or_state_government` from SAL-C10. | The deduction under s.16(ii) depends on the *employer*; with several employers the fact can differ per employer (section 6.3), so a case-level flag cannot be authoritative. |
| P2 | Does `GOVERNMENT` mean central/state only? | Use a closed enum `GOVERNMENT` (central or state government employee as defined for s.16(ii)) and `OTHER`. Wording is a **legal question for the CA** (Q6 covers s.16(ii)); until decided the fixture field carries the neutral name and the register keeps it `DRAFTER_UNVERIFIED`. | The fixture's old name hints at "central or state"; the CA has not decided whether other bodies qualify. |
| P3 | Parameter id namespace | Standardise on `SAL.*` (specification and manifest). Fixture parameter keys are renamed accordingly. Line codes `SALARY.*` are unchanged. | One namespace removes D4 and lets a future test map a fixture parameter to a release parameter by identical id. |
| P4 | Per-provision verification vocabulary | `VERIFIED_ARCHIVED`, `DRAFTER_UNVERIFIED`, `NOT_ARCHIVED_BLOCKED` (the register's source basis labels, plus the existing "not archived" state). A provision is `VERIFIED_ARCHIVED` only where the archived Finance Act 2025 text itself supports the statement (for example the s.17(2) limits and the 115BAC(1A) slab table). Everything else stays `DRAFTER_UNVERIFIED`. | Labels exactly mirror `SALARY_LEGAL_SOURCE_REGISTER.md`; no label is improved. |
| P5 | Where per-step provisions come from | Each step gets a `provision` field copied from the specification's formula table (section 5.7) and a `parameter_ids` list. No new law is stated. | Satisfies the traceability requirement (R8) without reinterpretation. |
| P6 | Fixture schema version | Add `fixture_format_version: "candidate-2"` to every file and describe the change; the candidate files stay outside `packages/qa-fixtures/cases` and outside the canonical manifest schema. | The correction is a format fix, not a promotion. |

## 3. Target structure

### 3.1 Employer-level government representation (D2)

```json
"employers": [
  {
    "employer_ref": "E1",
    "employer_name": "Synthetic Government Department",
    "employer_type": "GOVERNMENT",
    "employer_type_basis": "DRAFTER_UNVERIFIED",
    "...": "..."
  }
]
```

- `employer_type` is **required** on every employer when `entertainment_allowance_received` is present, otherwise optional and
  defaulted to `OTHER` in the *specification*, never silently in a fixture (a fixture states it).
- Remove `taxpayer_facts.employer_is_central_or_state_government` (SAL-C10 only; no other fixture holds it). `taxpayer_facts` is kept
  only if another case needs it; otherwise the empty object is removed.
- Specification 3.1: delete the row `employerIsGovernment`; in 3.2 keep `employerType` and add the sentence "authoritative; there is no
  case-level government flag." Add the same to the traceability matrix (section 12) and to the blocker table if a flag-less entertainment
  allowance is already a blocker.
- The audit script (`audit-fixtures.cjs`, scratchpad, not committed) reads `c.taxpayer_facts.employer_is_central_or_state_government`; any
  re-run for the corrected fixtures must read `employers[].employer_type === 'GOVERNMENT'`. Its arithmetic is unchanged.
- Cases to touch: SAL-C10 (required). Check SAL-C14 to SAL-C16 and any case with an entertainment allowance for implicit assumptions
  (the `grep` of this session found the flag only in SAL-C10).

### 3.2 Parameters (D3a, D4)

Every fixture lists **all** parameters that its formulas use, under `SAL.*` ids, each with `value`, `legal_provision`,
`source_id`, `verification` (`DRAFTER_UNVERIFIED` or `VERIFIED_ARCHIVED`) and `blocked_by` where applicable:

| Parameter (manifest id) | Used by (steps) | Verification today | blocked_by |
| --- | --- | --- | --- |
| `SAL.STANDARD_DEDUCTION.OLD` | s.16(ia), old regime | `DRAFTER_UNVERIFIED` | B-01, B-03 |
| `SAL.STANDARD_DEDUCTION.NEW` | s.16(ia), new regime | `DRAFTER_UNVERIFIED` | B-02 |
| `SAL.EA.CAP` | s.16(ii) fixed limb | `DRAFTER_UNVERIFIED` | B-01 |
| `SAL.EA.BASIC_PERCENT` | s.16(ii) 20% limb | `DRAFTER_UNVERIFIED` | B-01, Q6 |
| `SAL.HRA.METRO_PERCENT` | rule 2A, second limb (metro) | `DRAFTER_UNVERIFIED` | B-05, Q8 |
| `SAL.HRA.NON_METRO_PERCENT` | rule 2A, second limb (non-metro) | `DRAFTER_UNVERIFIED` | B-05, Q8 |
| `SAL.HRA.RENT_EXCESS_PERCENT` | rule 2A, third limb | `DRAFTER_UNVERIFIED` | B-05, Q8 |
| `SAL.HRA.METRO_CITIES` | which city class applies | no value (CA to supply) | B-05, Q8 |

Rules: include a parameter in a fixture whenever any step or provision of that case depends on it (for example C05 to C07
list the three HRA percentages; C10 lists `SAL.EA.CAP` and `SAL.EA.BASIC_PERCENT`; every computed case lists the regime's
standard deduction). A fixture never lists a parameter it does not use. The *values* are not changed and no value is "verified" by
this correction. Where the draft value comes from an unarchived source the label stays `DRAFTER_UNVERIFIED`.

### 3.3 Per-step provision references (D3c)

Each `computation_steps[]` entry gains:

```json
{ "step": 5, "description": "...", "formula": "...", "operands": "...", "result": "...",
  "provision": "s.16(ii)", "parameter_ids": ["SAL.EA.CAP", "SAL.EA.BASIC_PERCENT"], "provision_status": "DRAFTER_UNVERIFIED" }
```

The provision text for a step is the same string used in the specification's formula table (5.7) for the matching component,
so a reviewer can compare one-to-one. Steps that only sum or select (gross, totals) cite the same provisions as the trace line (for
example `ss.15, 17(1)`). A step for which the specification names no provision stops the edit and is raised as a documentation
question, not filled by guesswork.

### 3.4 Per-provision verification (D3b)

Replace the constant `source_status: "SEE_SALARY_LEGAL_SOURCE_REGISTER"` with one of the P4 labels plus a `register_row` pointer
(the register row identifier) and, for non-verified rows, `blocked_by`. The assignment is copied from the register's existing
source-basis column. The edit shall not upgrade any label: where the register says `DRAFTER_UNVERIFIED`, the fixture says
`DRAFTER_UNVERIFIED`. A mapping table (provision to label to register row) is produced first and approved by the CA's delegate before
any fixture is edited.

## 4. Sequence for the later authorised increment

1. CA/owner approves P1 to P6 (or amendments) in writing; no decision is recorded in this plan.
2. Produce the provision-to-label mapping table from the register; review it against the register (no upgrades).
3. Edit the specification: section 3.1 row removed, 3.2 sentence added, section 12 matrix rows updated, and parameter names kept as `SAL.*`.
4. Edit the 16 fixtures mechanically with a one-off script kept in the scratchpad (not committed); compare diffs by field, not by hand.
5. Update `SALARY_GOLDEN_CASE_REGISTER.md` sections for C05 to C07, C10 and the case table where the displayed parameters or flag changed.
6. Update `CA_REVIEW_PACK.md` defect table: D2, D3 and D4 marked "corrected" with the date; the recalculation checklist's dependency
   column keeps its text.
7. Re-run the read-only audit: parse all 16 files; recompute all 13 computed amounts from the inputs (must remain 725000.00, 750000.00,
   0.00, 880000.00, 800000.00, 1450000.00, 925000.00, 647600.00, 625000.00, 785000.00, 885000.00, 825000.00, 850000.00; blocked cases
   still have no figure); confirm no PAN-shaped value; confirm every case is still `UNAPPROVED_CANDIDATE`, `NOT_REVIEWED`, no reviewer.
8. `pnpm format:check`, `pnpm validate:fixtures`, `pnpm validate:rules`: unchanged results (the candidates are outside both validators'
   scope; this must be shown, not assumed).
9. Commit locally; do not push.

## 5. Invariants (the correction must not break these)

- **Status preserved:** every fixture keeps `"status": "UNAPPROVED_CANDIDATE"`, `review.approval_status: "NOT_REVIEWED"`,
  `ca_reviewer: null`; no field `approved`, no hash-lock, no move into `packages/qa-fixtures/cases`.
- **No expected amount changes.** If the audit disagrees after the edit, the edit is wrong, not the amount.
- **No legal interpretation changes** (including the HRA percentages and the entertainment allowance limbs): only labels, ids and
  structure.
- **No invented CA result.** Nothing is written in a `ca_*` field.
- The synthetic release `ENGINE-TEST-NON-STATUTORY`, rules, releases and sources stay untouched.
- Every fixture continues to carry the notice that it must not be used as an expected result by any test until a CA reviewer
  approves it.

## 6. Risks and how they are controlled

| Risk | Control |
| --- | --- |
| A mechanical edit silently changes a number | Step 7 recomputation from inputs; diff check on `expected_output` blocks (must be byte-identical) |
| A label is "improved" during edit | Mapping table from the register is approved first; reviewer diffs against it |
| Renaming parameters breaks a later consumer | No consumer exists yet (no code reads the candidates); the rename is done before Phase 9B |
| Case-level flag removal hides a government case | Entertainment-allowance cases fail the audit if `employer_type` is absent (a negative check is added to the read-only audit) |
| Scope creep into the CA's questions | P2 and the HRA city list remain open; the plan only moves where facts live |

## 7. What this plan does not do
It does not edit a fixture, change a number, decide P1 to P6, promote any case, record a CA decision, or touch
`packages/qa-fixtures`. It lists changes so they can be approved before anyone edits.
