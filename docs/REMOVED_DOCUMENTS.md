# Removed documents

Dated checkpoints, one-off reviews and CA-process packs that the 2026-11-27 direction reset made
redundant were deleted in the cleanup commit that adds this file. They remain in git history: restore any
of them with `git show 14e4a72:<path>` (14e4a72 is the last commit that still had them).
`docs/PROJECT_STATUS.md` and other frozen documents still cite some of these paths; the citation is a
historical record, not a live link.

- Checkpoints: `docs/WAVE0_WAVE1_CHECKPOINT_2026-11-21.md`, `docs/WAVE1_DOCUMENT_WORKFLOW_CHECKPOINT_2026-11-21.md`,
  `docs/WAVE1.5_DOCUMENT_INTELLIGENCE_CHECKPOINT_2026-11-21.md`, `docs/WAVE2_CHECKPOINT_2026-11-21.md`,
  `docs/STAGE0A_BASELINE_VERIFICATION_2026-11-23.md`, `docs/STAGE0_EXIT_CHECKLIST.md`
- Reviews and reports: `docs/REMEDIATION_2026-11-21.md`, `docs/P4_USABILITY_REPORT.md`,
  `docs/RECONCILIATION_REVIEW_REPORT.md`, `docs/ITR1_REVIEW_DRAFT_2026-11-23.md`,
  `docs/reviews/END_TO_END_REVIEW_2026-11-22.md`, `docs/reviews/INTEREST_ARCHITECTURE_REVIEW_2026-11-22.md`
- Superseded plans and designs: `docs/ITR1_VERTICAL_SLICE_PLAN.md`, `docs/WF001A_PREPARER_WORKSPACE_DESIGN_2026-11-22.md`
  (replaced by `docs/design/03-single-canvas-luxury-redesign.md`), `docs/RUNTIME_MATRIX.md`,
  `docs/design/future-state/`, `docs/briefs/practice-ops-agent-brief.md` (Practice Ops is built)
- CA-gated process packs: `docs/CA_VALIDATION_PACKAGE.md`, `docs/SAMPLE_SUBMISSION_CHECKLIST.md`,
  and under `docs/statutory/AY2026-27/`: `CA_ANSWER_SHEET_Q1_Q20.md`, `CA_INPUT_REQUIRED_SALARY.md`, `CA_REVIEW_PACK.md`,
  `FINAL_CA_REVIEW_CHECKLIST.md`, `FIXTURE_CORRECTION_PLAN.md`, `Q1_RETRIEVAL_DECISION_DRAFT.md`,
  `SALARY_REVISION_LOG_9A3.md`, `SALARY_DESIGN_DECISIONS_9A4.md`, `SOURCE_ACQUISITION_*.md`,
  `SOURCE_RETRIEVAL_REMEDIATION_SPEC.md`, `ACQUISITION_LOG_2026-11-24.md`, `PROPOSED_SALARY_RELEASE_MANIFEST.yml`,
  `SALARY_GOLDEN_CASE_REGISTER.md` and `candidate-fixtures/` (28 unapproved salary candidates)
