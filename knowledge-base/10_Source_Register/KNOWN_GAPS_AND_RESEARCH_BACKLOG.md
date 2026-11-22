# Known source gaps — must be closed before affected features are production-enabled

| Gap ID | Missing / not fully verified | Impact | Required action | Status |
|---|---|---|---|---|
| KB-001 | Complete consolidated Income-tax Rules, 1962 and full relevant amendment chain | AY 2026-27 rule implementation | Retrieve principal Rules + all applicable Gazette amendments; build dated consolidation; CA review | OPEN |
| KB-002 | Standalone enacted Finance Act 2025 text | Transition and amendment provenance | Obtained 2026-11-21 from e-Gazette as `03_Finance_Acts/Finance_Act_2025.pdf` (Act No. 7 of 2025, SHA-256 recorded); provision-level mapping and CA sign-off remain | SOURCE OBTAINED — CA REVIEW PENDING |
| KB-003 | Full notification/circular register for supported years | Statutory changes/interpretations | Identify feature-specific notifications and circulars by number/date/status | OPEN |
| KB-004 | New Act Tax Year 2026-27 ITR forms, schemas and validation documents | New-law filing engine | Verify whether and when TY return forms/schemas are notified/published; do not reuse AY schema | OPEN |
| KB-005 | Current Type 2 ERI API and sandbox documentation for new Act | Direct filing | Obtain written ITD/ERI confirmation, docs, creds, sandbox and approvals | OPEN |
| KB-006 | Full tax treaty text / protocol / MLI source set | DTAA and foreign income | Collect relevant treaty source by country and effective date; include notification and MLI position | FEATURE-GATED |
| KB-007 | Foreign exchange conversion rates and official source policy | Foreign income / foreign assets | Verify rule, currency, rate source, relevant date and precision for each workflow | OPEN |
| KB-008 | Historical law packs for AYs before AY 2026-27 | Historical return support | Build period-specific rule releases only as product scope requires | NOT IN MVP |
| KB-009 | Full CBDT circulars / instructions and judicial precedent catalog | Advanced interpretation | Feature-specific legal research and status checks | ONGOING |
| KB-010 | New form 26 / 145 / 146 technical schemas and utilities | New Act statutory form generation | Download current prescribed form, rules, schema and validation; version and test | OPEN |
| KB-011 | Enacted text of Income-tax Act, 1961 §§288A and 288B | Statutory rounding of total income and tax payable for AY 2026-27 | Archive official Act/Gazette bytes with SHA-256; obtain CA interpretation and independently derived boundary expected results before any rounding policy is released | LEGAL_SOURCE_REQUIRED |
| KB-012 | Income-tax Act, 2025 §516 rounding provision and commencement | TY 2026-27 statutory rounding | Verify the enacted section text, the Rules 2026 cross-reference and commencement separately from Act 1961; CA sign-off | LEGAL_SOURCE_REQUIRED |
| KB-013 | Income-tax Rules, 1962 Rule 119A interest-base rounding | Interest under Act 1961 §§234A/234B/234C | Archive rule text and amendments; confirm the base-rounding method, thresholds and month conventions; CA sign-off | LEGAL_SOURCE_REQUIRED |
| KB-014 | Income-tax Rules, 2026 interest-base rounding instructions | TY 2026-27 interest computation | Obtain notified Rules 2026 text and circulars; confirm the mapping from the 1961 provisions; CA sign-off | LEGAL_SOURCE_REQUIRED |

The presence of a link in the source manifest does not mean its legal contents have been fully extracted or validated. Mark source status and feature availability separately.
