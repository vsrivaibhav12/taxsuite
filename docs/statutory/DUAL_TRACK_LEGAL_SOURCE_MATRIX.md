# Dual-track legal source matrix

Status: **Stage 0A baseline — CA approval pending.**
Prepared: 2026-11-23
Tracks:

- **Track A:** AY 2026-27, income FY 2025-26, Income-tax Act 1961 / Income-tax Rules 1962.
- **Track B:** Tax Year 2026-27, income FY 2026-27, Income-tax Act 2025 / Income-tax Rules 2026.

The tracks may share platform engineering, but they do not share statutory parameters, expected results, schemas, adapters or release approvals.

## Status vocabulary

| Status | Meaning |
| --- | --- |
| `VERIFIED_ARCHIVED` | Immutable repository bytes, SHA-256, retrieval record and CA source confirmation exist. |
| `ARCHIVED_CA_PENDING` | Immutable repository bytes and SHA-256 exist; CA confirmation and interpretation are still pending. |
| `RESEARCH_RETRIEVED_NOT_ARCHIVED` | Official bytes/text were retrieved into the development research area for this reconciliation, but are not immutable knowledge-base archives and cannot support a release. |
| `OFFICIAL_URL_ONLY` | Official URL is known; bytes are not held. |
| `IDENTIFIED_NOT_ARCHIVED` | Instrument identity is known from an authorised brief or official page, but bytes are not held. |
| `NOT_PUBLISHED_LOCATED` | No official bundle was located in the checked public source as of the stated date. |
| `NOT_COLLECTED` | Required source has not been collected. |

## Track A — AY 2026-27

| Source | Role | State on 2026-11-23 | Path / URL | Notes and next action |
| --- | --- | --- | --- | --- |
| Income-tax Act 1961, text applicable to AY 2026-27 | Primary law | `OFFICIAL_URL_ONLY` | `https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_1961_as_amended_by_fa_act_2026-1-pdf` | Indexed edition includes Finance Act 2026; do not use without a provision-level CA cut-off. Automated retrieval returned HTTP 403; obtain through an authorised route. |
| Income-tax Rules 1962, principal text and amendment chain | Subordinate law | `NOT_COLLECTED` | No single verified consolidated source | Build a dated consolidation through 31 March 2026; include rules 2A, 2B, 2BB, 3, 12 and TDS/Form 16 provisions relevant to the slice. |
| Finance Act 2025, Act No. 7 of 2025 | Track A amending Finance Act and amendment provenance | `ARCHIVED_CA_PENDING` | `knowledge-base/03_Finance_Acts/Finance_Act_2025.pdf` | SHA-256 `6eb45d58a1859b5a25ab3d4ce9a56726121662d76b2ce3ee3b87b66274d42dd6`; provision-level mapping and CA sign-off pending. |
| Finance Act 2026, s.2 and First Schedule Part I-A | Track A annual rates for AY 2026-27 | `RESEARCH_RETRIEVED_NOT_ARCHIVED` | Research copy `.dev/stage0a-research/finance-act-2026-egazette.pdf`; official URL `https://egazette.gov.in/WriteReadData/2026/271439.pdf` | Research SHA-256 `f01136356e61b2534328153941a68f13afd06fe8587d347757c89101d9cc564f`; archive immutably and obtain CA confirmation before release. |
| Finance Act 2026 clauses 4–34 | Track A procedural/transition clauses | `RESEARCH_RETRIEVED_NOT_ARCHIVED` | Same research copy and e-Gazette URL | Clause-level register: `docs/statutory/FA2026_APPLICABILITY_REGISTER.csv`. |
| Finance (No. 2) Act 2024 | Earlier amendment source, including new-regime standard-deduction provenance | `NOT_COLLECTED` | Exact official Gazette URL not identified in this increment | Obtain enacted text; do not rely on memory or commentary. |
| Notification No. 45/2026, G.S.R. 226(E) | AY 2026-27 ITR-1/ITR-4 Rule 12 and prescribed forms | `ARCHIVED_CA_PENDING` | `knowledge-base/06_Circulars_Notifications/Notification_No_45_2026_1962_Rules.pdf` | SHA-256 `b7ca15d6ca15c16ac8ad8c62cce86bc4b50b9208bcc07370298bff8515911964`; confirms two-house-property ITR-1 eligibility. |
| CBDT Notification No. 133/2025, G.S.R. 555(E) | Future/identified rule 3C/3D source | `IDENTIFIED_NOT_ARCHIVED` | Exact bytes not held | Identification remains from the owner brief; must be read from official bytes before any use. |
| CBDT circulars/instructions for AY 2026-27 | Interpretation/evidence | `NOT_COLLECTED` | Feature-specific instruments not yet identified | CA/owner to identify exact circular numbers and dates. |
| ITR-1 JSON schema V1.1 | Technical return contract | `ARCHIVED_CA_PENDING` | `knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1/ITR-1_2026_Main_V1.1.json` | SHA-256 `6a0ef9f64065431879dcc724869d8455a640bcf11279d1818eb19f11448ce763`; embedded version text still conflicts with catalogue label. |
| ITR-1 validation rules V1.0 | Department business validation | `ARCHIVED_CA_PENDING` | `knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1/ITR-1_Validation_Rules_AY_2026-27_V1.0.pdf` | SHA-256 `fd0e447af6c0a6ed43c29697722c4d469f42d5e7a0bad54e21bd4600803a100a`; rules not yet reconciled field-by-field. |
| ITR-1 schema change document V1.1 | Schema change note | `RESEARCH_RETRIEVED_NOT_ARCHIVED` | Research copy `.dev/stage0a-research/itr1-schema-change-v1.1.pdf`; official URL path `/2026-07/ITR%201_Schema%20change%20document_AY2026-27_V1.1.pdf` | Research SHA-256 `86fd1bcf287877b5a4c8ff091cc57ddcfd51d21fc41260eacec4ca070811b393`; archive immutably and confirm identity/CA pairing. |
| ITR-1 Excel utility V1.2 | Form-specific utility | `RESEARCH_RETRIEVED_NOT_ARCHIVED` | Research copy `.dev/stage0a-research/itr1-excel-utility-v1.2.zip`; official URL path `/2026-08/ITR1_AY_26-27_V1.2.zip` | Research SHA-256 `1bbcdc4e7c73d385591bfff812c5fcc9709d5856313df8c1b1547521f288588c`; portal lists latest release 31 July 2026. Do not assume compatibility with the common utility. |
| Common offline utility V1.2.5 | Multi-form utility | `OFFICIAL_URL_ONLY` / metadata snapshot | `https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-10/ITDe-Filing-2026-Setup-1.2.5.zip` | Portal lists latest release 16 October 2026; bytes not archived. Compatibility with ITR-1 schema/validation pairing is unconfirmed. |
| Transition/savings references | Cross-period proceedings | `RESEARCH_RETRIEVED_NOT_ARCHIVED` / partially collected | `knowledge-base/07_Transition_Guidance/TRANSITION_MATRIX.md`; official transition FAQ URL in Stage 0A TY register | CA review required for any AY case with post-1-April-2026 procedural events. |

## Track B — TY 2026-27

| Source | Role | State on 2026-11-23 | Path / URL | Notes and next action |
| --- | --- | --- | --- | --- |
| Income-tax Act 2025 as amended by Finance Act 2026 | Primary law | `OFFICIAL_URL_ONLY` | `https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf` | Official text was readable through research extraction; automated byte retrieval from CBDT returned HTTP 403. Archive exact bytes through an authorised route. |
| Income-tax Rules 2026, G.S.R. 198(E), 20 March 2026 | Subordinate law | `OFFICIAL_URL_ONLY` / text research only | `https://www.incometaxindia.gov.in/documents/d/guest/en-notified-it-rules-2026-20-03-2026-pdf` | Rules state commencement from 1 April 2026. Bytes and amendment/corrigendum chain not held; do not code from text extraction alone. |
| Finance Act 2026, s.3 and First Schedule Part I-B | Track B annual rates | `RESEARCH_RETRIEVED_NOT_ARCHIVED` | Same e-Gazette research copy and URL as Track A | Separate Track B release evidence; no parameter activation. |
| Finance Act 2026 clauses 35–129 | Amendments to the 2025 Act | `RESEARCH_RETRIEVED_NOT_ARCHIVED` | Same e-Gazette research copy and URL | Clause-level applicability register exists; CA must confirm interpretation and commencement. |
| Section 536 repeal/savings | Transition | `OFFICIAL_URL_ONLY` via the 2025 Act source | Same 2025 Act URL | Official transition FAQ describes the framework, but primary law controls. CA decision required per cross-period case. |
| CBDT transition FAQ | Research aid only | `RESEARCH_RETRIEVED_NOT_ARCHIVED` | `https://www.incometaxindia.gov.in/documents/81799/11848482/FAQs-on-Interplay-and-Transition.pdf` | Useful for transition mapping; not a substitute for the Act/Rules and carries its own general-guidance disclaimer. |
| TY 2026-27 ITR forms | Return forms | `NOT_PUBLISHED_LOCATED` in checked public download catalogue | `https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns` | Checked public catalogue exposed AY 2026-27 materials; no TY 2026-27 ITR bundle was located. Official FAQ Q3.12 says forms will be notified and made available on the e-filing portal. |
| TY 2026-27 machine-readable JSON schema | Return serialization | `NOT_PUBLISHED_LOCATED` | Same public download catalogue | No official schema bytes, URL, release date or SHA-256 held. |
| TY 2026-27 validation rules | Department business validation | `NOT_PUBLISHED_LOCATED` | Same public download catalogue | None held. |
| TY 2026-27 change note and utility | Return tooling | `NOT_PUBLISHED_LOCATED` | Same public download catalogue | None held; standalone/common utility compatibility unknown. |
| Forms 145/146/26 and related Rules 2026 materials | Future form workflows | `NOT_COLLECTED` / research notes only | `knowledge-base/05_New_Act_Forms_2026/` | Crosswalk is a research aid only; retrieve notified forms, rules, instructions and schema before coding. |

## Shared versus track-specific architecture

| Area | Shared? | Boundary |
| --- | --- | --- |
| Monorepo, TypeScript, API, web, worker | Yes | Shared infrastructure only; no tax-law semantics. |
| PostgreSQL schema and RLS | Yes | `law_framework`, `period_kind`, `tax_periods`, rule releases, calculations and return packages are keyed to one framework/period. |
| Decimal arithmetic, trace, rounding infrastructure | Yes | Mechanisms are shared; statutory policies and parameters are release-specific. |
| Tax engine `computeTaxCase()` | Yes as a pure executor | Receives exactly one `RuleBundle`; framework mismatch and period mismatch are blockers. |
| Rule metadata and releases | No | Track A and Track B releases are separate artefacts with separate source hashes, fixtures and approvals. |
| Golden fixtures and expected outputs | No | A Track B expected result cannot approve a Track A release, and vice versa. |
| ITR adapters and schema bundles | No | Each adapter pins one framework, form, period, schema release, validation release and approved utility combination. |
| Return packages, approvals and filing records | No | Package kind and payload hash bind to the track’s exact run and release evidence. |
| ERI/portal automation | Disabled for both | No portal scraping, credential storage, unattended submission or ERI call. |

## Current external blockers

1. Immutable Track A Act 1961 and Rules 1962 source bytes are still missing.
2. Immutable Track B Act 2025 and Rules 2026 source bytes are still missing.
3. No CA-approved statutory rule release or golden fixture exists on either track.
4. Track B return forms, schema, validation, change note and utility bundle are not published in the checked public source.
5. AY ITR-1 bundle is not approved: schema change document and utility evidence remain research-only, embedded schema version text conflicts with the catalogue label, and the release pairing needs CA approval.
