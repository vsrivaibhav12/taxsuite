# ITR-1 AY 2026-27 — legal and technical source-coverage matrix

**Framework:** Income-tax Act, 1961 and Income-tax Rules, 1962, as applicable to AY 2026-27 (income FY 2025-26).  
**Snapshot date:** 15 November 2026.  
**Purpose:** identify every source needed before any ITR-1 rule, calculation or adapter is implemented. This file is a source register, not a legal opinion and not a rule release.  
**Owner of legal sign-off:** CA reviewer (not yet assigned for this release).

## Scope of the first ITR-1 slice

The prescribed FORM ITR-1 for AY 2026-27 (substituted by Notification No. 45/2026) describes eligibility for a resident individual (other than not ordinarily resident) with:

- total income up to ₹50 lakh;
- income from salaries, **two** house properties, other sources (interest etc.);
- long-term capital gains under section 112A up to ₹1.25 lakh;
- agricultural income up to ₹5,000;
- and excludes a director of a company, a holder of unlisted equity shares, a case where TDS was deducted under section 194N, a case where income-tax is deferred on ESOP, and a person with assets (including financial interest in any entity) outside India.

Everything outside that description is out of scope for the first slice. ITR-2 capital gains work is explicitly deferred.

## Status vocabulary

| Status | Meaning |
| --- | --- |
| `VERIFIED_LOCAL_HASH` | File is present locally, SHA-256 recorded and at least parsed/read once. |
| `HASH_RECORDED` | File is present and hashed, but its content has not been read against the legal question. |
| `SNAPSHOT_ONLY` | Version/date seen on the official portal snapshot; no local immutable copy. |
| `NOT_COLLECTED` | Required source not in the knowledge base and no verified official copy held. |
| `URL_ONLY_NOT_ARCHIVED` | Only an official URL is recorded. No bytes are held, so the source cannot support a rule, trace or release. |
| `BLOCKED_ACCESS` | Official URL returned an access error (HTTP 403). No bypass was attempted. |
| `OUT_OF_SCOPE` | Source governs a different framework/period than this slice. |

A source is not "verified law" merely because a hash exists. Legal verification requires a CA reviewer to read the instrument and record applicability.

## A. Primary legislation

| ID | Source | Issuer | Publication date | Effective date | Official URL | Local path | Retrieved | SHA-256 | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LAW-61 | Income-tax Act, 1961 — consolidated edition currently indexed as amended by Finance Act 2026. For AY 2026-27 the applicable text is the Act as amended up to Finance Act 2025, with provision-wise commencement confirmed; the indexed FA-2026 edition is **not confirmed** as the AY 2026-27 text and is not an archived source. | Parliament; consolidated edition published by CBDT | Not stated on face of the indexed consolidated edition | Provision-specific; confirm per section | https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_1961_as_amended_by_fa_act_2026-1-pdf | — | Not retrieved (403 on 2026-11-15) | — | `URL_ONLY_NOT_ARCHIVED` (HTTP 403 on retrieval attempt) |
| FA-2025 | Finance Act, 2025 — rates and amendments for FY 2025-26 / AY 2026-27 (Act No. 7 of 2025, assented 29 March 2025) | Parliament | e-Gazette `CG-DL-E-29032025-262125` | First Schedule rates for FY 2025-26/AY 2026-27; other amendments provision-specific | https://egazette.gov.in/WriteReadData/2025/262125.pdf | `03_Finance_Acts/Finance_Act_2025.pdf` | 2026-11-21 | `6eb45d58a1859b5a25ab3d4ce9a56726121662d76b2ce3ee3b87b66274d42dd6` | `HASH_RECORDED` — bytes pinned; provision-level mapping and CA sign-off pending (LSR-ITR1-02) |
| FA-2026 | Finance Act, 2026 — amendments for TY 2026-27 (income FY 2026-27) and later, subject to commencement. **Not** an AY 2026-27 rates source. | Parliament | Not confirmed | Provision-specific; confirm per section | https://www.incometaxindia.gov.in/documents/d/guest/finance-act-2026-pdf-1 | — | Not retrieved (403 on 2026-11-15) | — | `URL_ONLY_NOT_ARCHIVED` |
| LAW-25 | Income-tax Act, 2025 (Act 30 of 2025) — TY 2026-27 framework | Parliament | Not confirmed | Generally 1 April 2026, subject to provision-specific commencement and s.536 savings | https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf | — | Not retrieved (403 on 2026-11-15) | — | `URL_ONLY_NOT_ARCHIVED`; `OUT_OF_SCOPE` for AY 2026-27, required for the TY 2026-27 pack |

**Material finding:** AY 2026-27 rates and limits are supplied by the **Finance Act 2025**, not by the Finance Act 2026. The FA 2025 bytes are archived (SHA-256 above) but its First Schedule and every threshold still need provision-level mapping and CA sign-off. Finance Act 2026 belongs to the TY 2026-27 (income FY 2026-27) source pack and must not be cited for an AY 2026-27 computation. The consolidated 1961 Act and the 1962 Rules are not archived, so no rate, slab, rebate or threshold may be released for AY 2026-27 yet.

## B. Subordinate legislation (Income-tax Rules, 1962)

| ID | Source | Issuer | Publication date | Effective date | Official URL | Local path | Retrieved | SHA-256 | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RULE-12 | Rule 12 read with Appendix-II, as amended for AY 2026-27 | CBDT | Amendment dated 30 March 2026 (within NOTIF-45) | 31 March 2026; applies to returns filed for AY 2026-27 | See NOTIF-45 | See NOTIF-45 | 2026-11-15 | See NOTIF-45 | `HASH_RECORDED` (amendment only; base rule text pending) |
| NOTIF-45 | Notification No. 45/2026 — Income-tax (Second Amendment) Rules, 2026, G.S.R. 226(E) | Ministry of Finance, Department of Revenue, CBDT | 30 March 2026 | 31 March 2026; applies to AY 2026-27 returns as stated | https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-04/Notification%20No.45_2026.pdf | `06_Circulars_Notifications/Notification_No_45_2026_1962_Rules.pdf` | 2026-11-15 | `b7ca15d6ca15c16ac8ad8c62cce86bc4b50b9208bcc07370298bff8515911964` | `VERIFIED_LOCAL_HASH` (first pages read; full instrument/form not line-by-line reviewed) |
| RULES-62 | Principal Income-tax Rules, 1962 and full amendment chain applicable to AY 2026-27 | CBDT | Not collected | Reconstruct as at each relevant date | No single verified consolidated source | — | — | — | `NOT_COLLECTED` (KB-001) |
| TDS-RULES | Rule 31 / 31A / 31AB — TDS certificates, statements and annual tax statement used as salary/TDS evidence | CBDT | Not collected | Not verified | Not collected | — | — | — | `NOT_COLLECTED`; exact rule numbers to be confirmed from RULES-62 |
| SALARY-RULES | Rule 2BB and Rule 3 — allowance exemptions and perquisite valuation (only if the slice computes them) | CBDT | Not collected | Not verified | Not collected | — | — | — | `NOT_COLLECTED`; scope decision required |

The notification is the controlling amendment for the AY 2026-27 form. It substitutes FORM ITR-1 and amends rule 12, including the change from "one house property" to "two house properties" in the eligibility clauses. It does not substitute for the principal Rules, which are still missing.

## C. Notifications and circulars

| ID | Source | Issuer | Publication date | Effective date | Official URL | Local path | Retrieved | SHA-256 | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CIRCULAR-REGISTER | CBDT circulars, instructions and orders applicable to AY 2026-27 | CBDT | Not built | — | https://wmstatic-prd.incometaxindia.gov.in/circulars | — | — | — | `NOT_COLLECTED` (KB-003) |
| CIRCULAR-ITR1 | Any circular explaining ITR-1 eligibility, two-house-property treatment, 112A reporting or filing relief for AY 2026-27 | CBDT | Not identified | — | Not identified | — | — | — | `NOT_COLLECTED`; research required before any interpretation is coded |

A circular cannot override the Act or Rules. Where a circular is beneficial or adverse, the reviewer must record its statutory basis and effect before it influences a rule.

## D. Prescribed form, schema and validation (technical contract)

| ID | Source | Issuer | Publication / release date | Effective date | Official URL | Local path | Retrieved | SHA-256 | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FORM-ITR1 | Prescribed FORM ITR-1 (SAHAJ), Appendix-II, substituted by Notification No. 45/2026 | CBDT | 30 March 2026 | AY 2026-27 | See NOTIF-45 | `06_Circulars_Notifications/Notification_No_45_2026_1962_Rules.pdf` | 2026-11-15 | `b7ca15d6ca15c16ac8ad8c62cce86bc4b50b9208bcc07370298bff8515911964` | `VERIFIED_LOCAL_HASH` (form text present; pagination not fully reviewed) |
| ITR1-SCHEMA-V1.1 | ITR-1 JSON Schema V1.1 — AY 2026-27 | DGIT(S) / e-filing project | 30 June 2026 (URL path `2026-06`; no release date embedded in the file) | AY 2026-27 | https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-06/ITR-1_2026_Main_V1.1.json | `04_Forms_and_Schemas/AY_2026_27/ITR_1/ITR-1_2026_Main_V1.1.json` | 2026-11-15; re-fetched and hash-matched 2026-11-21 | `6a0ef9f64065431879dcc724869d8455a640bcf11279d1818eb19f11448ce763` | `VERIFIED_LOCAL_HASH — BYTES PINNED`; parses as JSON Schema **draft-04**, 148,921 bytes, root `ITR.ITR1`, 64 definitions. The embedded `SchemaVer`/`FormVer` patterns still read `Ver1.0`; release label conflict recorded, CA approval pending. Not activated. |
| ITR1-VALIDATION-V1.0 | ITR-1 Validation Rules for AY 2026-27, Version 1.0 | CBDT eFiling Project; Directorate of Income Tax (Systems) | 15 May 2026 (stated on the document) | AY 2026-27 | https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-05/CBDT_e-Filing_ITR%201_Validation%20Rules_AY%202026-27.pdf | `04_Forms_and_Schemas/AY_2026_27/ITR_1/ITR-1_Validation_Rules_AY_2026-27_V1.0.pdf` | 2026-11-15; re-fetched and hash-matched 2026-11-21 | `fd0e447af6c0a6ed43c29697722c4d469f42d5e7a0bad54e21bd4600803a100a` | `VERIFIED_LOCAL_HASH — BYTES PINNED`; 555,796 bytes. First page read; individual rules not yet reconciled. Independently versioned from the schema; not activated. |
| ITR1-CHANGE-V1.1 | ITR-1 schema-change document for V1.1 | DGIT(S) / e-filing project | 30 June 2026 per portal catalogue | AY 2026-27 | Not captured; download from the official portal as authorised | — | — | — | `NOT_COLLECTED` (LSR-ITR1-07); the direct file URL has not been confirmed |
| UTILITY-COU | Common Offline Utility for ITR-1/2/3/4, v1.2.5 | e-filing project | Released 16 October 2026 per portal snapshot | AY 2026-27 | Portal download page | — | — | — | `SNAPSHOT_ONLY`; not a legal source and not archived |

**Release reconciliation (15 November 2026):** the ITR-1 schema is the **30 June 2026** release, confirmed by the official URL path `.../2026-06/ITR-1_2026_Main_V1.1.json`. The **13 August 2026** date belongs to **ITR-2**, whose schema (`.../2026-08/ITR-2_2026_Main_V1.2.json`) and change document V1.2 share that release month. The earlier catalogue note assigning 13 August to ITR-1 was wrong and has been corrected.

**Pairing risk (blocking):** schema V1.1 (30 June 2026) and validation rules V1.0 (15 May 2026) are independently versioned: validation predates the schema release. FORM ITR-1 (Notification 45/2026, 30 March 2026) and the offline utility v1.2.5 (16 October 2026) have separate dates again. The four-artefact combination is unconfirmed and must be approved by the CA reviewer before an adapter is written. A dedicated Draft-04 harness exists (see `packages/validation`), but it does not make the release combination official.

**Release provenance record (21 November 2026):** `ITR1_RELEASE_PROVENANCE.json` in this folder pins the schema and validation bytes independently. Both official URLs returned HTTP 200 on 2026-11-21 and the re-downloaded bytes matched the archived copies exactly:

| Artefact | Catalogue reference | SHA-256 | State |
| --- | --- | --- | --- |
| Schema `ITR-1_2026_Main_V1.1.json` | 30 June 2026, path `2026-06` | `6a0ef9f6…8ce763` | Bytes pinned; embedded version text says `Ver1.0`; CA approval pending |
| Validation `ITR-1_Validation_Rules_AY_2026-27_V1.0.pdf` | V1.0, 15 May 2026, path `2026-05` | `fd0e447a…03a100a` | Bytes pinned; CA approval pending |
| Schema change document V1.1 | 30 June 2026 | — | Not collected (`LSR-ITR1-07`) |
| Common Offline Utility v1.2.5 | 16 October 2026 | — | Portal snapshot only |

`activation_allowed` is `false` in the provenance record until the CA reviewer approves the exact combination. The 13 August 2026 release remains ITR-2 (`ITR-2_2026_Main_V1.2.json`) and is explicitly excluded from this record.

## E. Provision-level coverage for the slice

Every row below is required by the first slice. Because the Act text is blocked and the Rules are not collected, all legal-content rows are blocked. Section numbers identify scope only; they are not a statement of the current text.

| Provision | Topic | Used for | Source status |
| --- | --- | --- | --- |
| s.139(1) | Return of income and due date | Filing workflow, s.234A/B/C | `BLOCKED_ACCESS` (Act); due-date notification not collected |
| s.140A | Self-assessment | Tax payable computation | `BLOCKED_ACCESS` |
| s.234A, 234B, 234C | Interest for default | Interest computation | `BLOCKED_ACCESS`; exact rounding/rate source not collected (KB-013) |
| s.234F | Late filing fee | Fee computation | `BLOCKED_ACCESS` |
| s.288A, 288B | Rounding of total income and tax | Final rounding | `BLOCKED_ACCESS` (KB-011); no statutory rounding policy may be released |
| s.15, 16, 17 | Salaries | Salary schedule | `BLOCKED_ACCESS` |
| s.10(5), 10(10), 10(10AA), 10(13A), 10(14) | Salary exemptions (LTA, gratuity, leave encashment, HRA, special allowances) | Exemptions in salary | `BLOCKED_ACCESS`; underlying Rules also not collected |
| s.22–27 | Income from house property, including s.23(2) two self-occupied properties and s.24 deductions | House-property schedule | `BLOCKED_ACCESS` |
| s.56 | Income from other sources | Interest and other-source income | `BLOCKED_ACCESS` |
| s.112A | Long-term capital gains on listed equity, up to ₹1.25 lakh for ITR-1 eligibility | LTCG schedule and tax | `BLOCKED_ACCESS`; the ₹1.25 lakh figure is taken from the prescribed form, not yet verified against the Act |
| s.115BAC | Default/new tax regime and slab conditions | Regime comparison | `BLOCKED_ACCESS`; FA 2025 slab table not collected |
| s.80C, 80CCD(1), 80CCD(1B), 80CCD(2), 80D, 80DD, 80DDB, 80E, 80EE/80EEA/80EEB, 80G, 80GG, 80TTA, 80TTB, 80U | Chapter VI-A deductions exposed by ITR-1 | Deduction schedule | `BLOCKED_ACCESS`; the exact ITR-1 field subset must be confirmed from the schema and validation rules |
| s.87A | Rebate | Tax computation | `BLOCKED_ACCESS`; FA 2025 limits not collected |
| s.90, 91 | Foreign tax relief | Not in slice | `OUT_OF_SCOPE` (ITR-1 excludes foreign assets) |
| s.44AB, 44AD, 44ADA | Business/professional income | Not in slice | `OUT_OF_SCOPE` |

## F. Blocking research tickets — label `LEGAL_SOURCE_REQUIRED`

| Ticket | Missing source | Blocks | Required action |
| --- | --- | --- | --- |
| LSR-ITR1-01 | Income-tax Act, 1961 consolidated text | Every provision row in section E | Obtain an authenticated official copy via a permitted channel; record URL, retrieval date and hash. Do not bypass the 403. |
| LSR-ITR1-02 | Enacted Finance Act, 2025 (First Schedule and AY 2026-27 amendments) | All rates, slabs, rebate and threshold values | **Source obtained 2026-11-21**: e-Gazette `CG-DL-E-29032025-262125`, Act No. 7 of 2025, assented 29 March 2025, archived as `03_Finance_Acts/Finance_Act_2025.pdf` (SHA-256 `6eb45d58…202204`). Remaining: provision-level commencement mapping and CA sign-off. |
| LSR-ITR1-03 | Finance Act, 2026 | TY 2026-27 (income FY 2026-27) amendments under the Income-tax Act, 2025; **nothing** for an AY 2026-27 computation | Obtain authenticated copy; confirm which provisions apply to FY 2025-26 versus FY 2026-27. Do not cite it for any AY 2026-27 rate, slab, rebate or threshold. |
| LSR-ITR1-04 | Principal Income-tax Rules, 1962 plus amendment chain to 31 March 2026 | Rule 12 base text, Form 16/TDS rules, salary rules | Build a dated consolidation; CA review. |
| LSR-ITR1-05 | Rule 31 / 31A / 31AB and Form 16 / 26AS evidence requirements | TDS credit reconciliation | Collect current rule text and prescribed forms. |
| LSR-ITR1-06 | CBDT circular/instruction register for AY 2026-27 | Interpretations, filing relief, eligibility clarifications | Build a feature-specific register with status and treatment. |
| LSR-ITR1-07 | ITR-1 schema-change document for V1.1 | Adapter scope and field-level changes | Obtain the exact PDF from the portal; pair with schema V1.1 and validation release. |
| LSR-ITR1-08 | Confirmed release pairing: FORM ITR-1 + schema V1.1 + validation + utility | Official validation and export | Verify on the live portal at build time; record all four hashes in one release record. |

## G. Verification limits

- Hashes above were computed locally on 2026-11-15 with SHA-256 over the exact bytes in this knowledge base.
- Primary Act, Rules, Finance Act 2025 and 2026 sources could not be retrieved because the official host returned HTTP 403. No authentication, CAPTCHA or access control was bypassed, and no mirror was substituted.
- Update 2026-11-21: the enacted Finance Act 2025 was retrieved from the official e-Gazette (`https://egazette.gov.in/WriteReadData/2025/262125.pdf`) after retrying authorised alternatives. Its identity was verified by rendering page 1 (Act No. 7 of 2025, 29 March 2025) and its SHA-256 is recorded in the source manifest. The consolidated 1961 Act, its Rules 1962 chain and Finance Act 2026 remain unretrieved; the CBDT host still returns HTTP 403 and no bypass was attempted. Full outcomes: `10_Source_Register/retrieval_retry_2026-11-21.json`.
- Update 2026-11-21 (schema provenance): the ITR-1 schema and validation URLs returned HTTP 200 without authentication and the re-downloaded bytes matched the archived SHA-256 values. This confirms byte provenance, not the legal release pairing or the correctness of the `Ver1.0` embedded label.
- The validation PDF was read only on its first page; the schema was parsed but its field-level rules were not reconciled with the validation document.
- No CA reviewer has signed this matrix. No rule release exists, no tax provision may be implemented and no expected output may be asserted until the tickets above are closed and approved.
- This file and `ITR1_RELEASE_PROVENANCE.json` are listed in `knowledge-base/LOCAL_FILE_CHECKSUMS.sha256`.
