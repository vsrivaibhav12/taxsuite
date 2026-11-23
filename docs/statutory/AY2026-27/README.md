# Statutory specification package — salary, AY 2026-27

Phase 9A review package. **Specification only: no statutory computation code exists, no rule is released, and nothing here is CA-approved.**

| Order | Document | Purpose |
| --- | --- | --- |
| 1 | `SALARY_LEGAL_SOURCE_REGISTER.md` | What is archived (with SHA-256), what is missing (blockers B-01…B-09), and what the archived Finance Act 2025 does and does not change |
| 2 | `SALARY_COMPUTATION_SPECIFICATION.md` | Inputs, Form 16 evidence mapping, computation sequence, validation, traceability, release integration |
| 3 | `SALARY_REGIME_COMPARISON.md` | Old versus new regime for each component |
| 4 | `SALARY_SUPPORTED_SCOPE.md` | IN / RESTRICTED / DEFERRED / UNSUPPORTED / TRACKED classification of every component and its blocking effect (revised in Phase 9A.3) |
| 5 | `SALARY_GOLDEN_CASE_REGISTER.md` and `candidate-fixtures/` | 28 candidate cases (C01 to C28), all `UNAPPROVED_CANDIDATE` |
| 6 | `SALARY_CA_DECISION_REGISTER.md` | Questions Q1–Q20, source closure, specification and golden-case sign-off (all blank) |
| 7 | `SOURCE_ACQUISITION_READINESS.md` | Read-only assessment of `fetch_official_sources.py` and the B-01…B-09 acquisition checklist |
| 8 | `CA_REVIEW_PACK.md` | One-page review entries Q1–Q20 grouped by dependency, golden-case recalculation checklist, documentation defects, Phase 9B dependencies |
| 9 | `SOURCE_RETRIEVAL_REMEDIATION_SPEC.md` | Proposed (unimplemented) requirements for a safer retrieval tool: id selection, host allow-list, no 403 retries, metadata, append-only records |
| 10 | `SOURCE_ACQUISITION_RECORDS.md` | Prepared acquisition records for B-01, B-02, B-04, B-05, B-06 with the B-01 amendment cut-off; nothing retrieved |
| 11 | `Q1_RETRIEVAL_DECISION_DRAFT.md` | Q1 decision draft for CA signature (options, risks, proposed controlled approach); undecided, unsigned |
| 12 | `FIXTURE_CORRECTION_PLAN.md` | Change plan for defects D2, D3 and D4 (applied in Phase 9A.3) |
| 13 | `SALARY_REVISION_LOG_9A3.md` | Phase 9A.3 revision log: scope and specification changes, B-04 notification entry, fixture transformation, verification, new open points |
| 15 | `SALARY_DESIGN_DECISIONS_9A4.md` | Phase 9A.4: decision proposals N-1 to N-5 (Q17 to Q20), notification and ITR-1 validation records, C17 to C28 summary, change log |
| 16 | `FINAL_CA_REVIEW_CHECKLIST.md` | Final checklist for the CA before any approval; all approval fields blank |
| 17 | `PROPOSED_SALARY_RELEASE_MANIFEST.yml` | Proposed release envelope (not a live release; not under `packages/tax-rules/releases/`) |

Basis labels used throughout: `VERIFIED_ARCHIVED` (read in held source bytes) and `DRAFTER_UNVERIFIED` (drafter's recollection; unusable until sourced and CA-confirmed).
Related existing records: `knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR-1_LEGAL_SOURCE_MATRIX.md`, `knowledge-base/10_Source_Register/KNOWN_GAPS_AND_RESEARCH_BACKLOG.md`, `docs/WAVE2_RULE_RELEASES.md`, `docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`.
