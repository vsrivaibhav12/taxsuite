# Phase B — ITR-1 completeness specification pack

**Status:** implementation preparation only. This pack does not approve a rule, release a parameter, create an expected result or satisfy owner verification.

**Framework:** Income-tax Act, 1961; FY 2025-26 / AY 2026-27.

**Gate:** Phase A differential and property testing is in place, and the first 10 DRAFT golden-case candidates exist. Production computation changes should still be tied to owner-reviewed expected results before they are treated as verified.

## 1. Scope

Phase B completes the common resident-individual ITR-1 surface:

1. multiple employers;
2. retirement and salary exemptions;
3. senior and super-senior old-regime slabs;
4. wider Chapter VI-A deductions;
5. raw AIS/Form 26AS/prefill imports;
6. official business-validation coverage;
7. safe ITR form routing.

Capital gains, regular business income, foreign assets/income, audit cases and unsupported presumptive situations remain outside Phase B.

## 2. Source baseline

Before implementation, each workstream must pin the exact source bytes or record an `ASSUMPTION` under the direction-reset rules:

- Income-tax Act, 1961 as applicable to AY 2026-27: ss.10, 15–17, 22–27, 56–57, 80C–80G, 80TTA/80TTB, 87A, 115BAC, 139, 234A–234C, 288A–288B.
- Finance Act 2025 and Finance Act 2026 applicability registers.
- Income-tax Rules, 1962 provisions relevant to salary exemptions and interest rounding.
- Official ITR-1 AY 2026-27 schema V1.1 and validation rules V1.0.
- Official utility behaviour where it affects serialization or validation only; utility behaviour must not override primary law.

## 3. Multiple employers

**Current state:** the engine now accepts multiple distinct employers and aggregates salary across them.

### 3.1 Implementation notes

`packages/tax-engine/src/computation/salary.ts` implements employer identity normalization:

- Employer key is `employerTan` if provided; otherwise normalized `employerName` (or `sourceName` as fallback).
- Multiple items with the same key are treated as duplicate entries and blocked with `DUPLICATE_EMPLOYER` unless every item in the group has `details.confirmedSeparateEmployment === true`.
- Same employer name with different TANs produces different keys and is treated as different employers.
- Gross salary and professional tax are summed across all salary items; the standard deduction and professional-tax cap are applied once per taxpayer.
- A trace line `SALARY.EMPLOYERS` records the normalized employer count.

### 3.2 Required behaviour

- Accept more than one salary item when each employer is distinct.
- Aggregate gross salary and professional tax only after employer identity is normalized.
- Apply the standard deduction once per taxpayer, not once per employer.
- Keep employer-level provenance and TDS separate for reconciliation.
- Continue to block duplicate employer entries that appear to be the same employer unless the preparer confirms they are separate employments.

### 3.3 Input model

- employer name;
- employer TAN where available;
- employment period;
- gross salary components;
- professional tax;
- source document and source reference.

### 3.4 Golden scenarios

- two employers, no exemptions;
- two employers with professional tax above the annual cap in aggregate;
- same employer name with different TAN;
- duplicate employer entry blocked.

## 4. Retirement and salary exemptions

**Current state:** salary exemption claims are record-only and block computation.

**Required behaviour:**

- Model gratuity, commuted pension, leave encashment, retrenchment and VRS as typed exemption claims.
- Apply eligible exemptions before the standard deduction.
- Keep HRA/LTA and other allowance exemptions separate from retirement exemptions.
- Do not compute an exemption from a document total without the underlying eligibility facts.

**Input model:**

- exemption type;
- amount received;
- eligible exemption amount where externally computed;
- employer category where relevant;
- service period / years of service where relevant;
- source document and evidence reference.

**Golden scenarios:**

- gratuity within and above the eligible limit;
- leave encashment for private and government employees;
- commuted pension with and without pension commutation percentage;
- HRA with rent paid, salary, basic + DA and city classification;
- exemption claim without evidence blocked.

## 5. Senior and super-senior slabs

**Current state:** age-category resolver and old-regime senior/super-senior slab tables are implemented.

### 5.1 Implementation notes

- `packages/tax-engine/src/computation/age-category.ts` resolves `GENERAL` / `SENIOR` / `SUPER_SENIOR` from a `TAXPAYER.DOB` or `PREFILL.DOB` fact as of the case period end.
- `packages/tax-engine/src/computation/slabs.ts` selects `TAX.SLABS.OLD.SENIOR` or `TAX.SLABS.OLD.SUPER_SENIOR` for the old regime when the tables exist; it falls back to the general table with a `SENIOR_SLABS_FALLBACK` warning if they are missing.
- `packages/tax-engine/src/compute.ts` resolves the age category once per computation and passes it to `readSlabs` and `computeSlabTax`.
- New-regime slabs remain age-independent.
- Senior-citizen advance-tax exemption continues to depend on the `ADVANCE_TAX_EXEMPT_SENIOR` fact; age category is not yet wired to auto-set that fact.

### 5.2 Required behaviour

- Derive age category from confirmed date of birth and the relevant statutory date.
- Apply the correct old-regime basic exemption and slab table.
- Keep new-regime slabs age-independent.
- Apply senior-citizen advance-tax exemption only when the statutory conditions are met.

### 5.3 Golden scenarios

- age 59/60 boundary;
- age 79/80 boundary;
- senior citizen with and without business income for advance-tax interest;
- old-regime rebate interaction at the senior basic-exemption boundary.

## 6. Wider Chapter VI-A deductions

**Current state:** the release models 80C/80CCC/80CCD(1) under an 80CCE aggregate cap, 80CCD(1B), 80D with self/family/parent/senior/preventive breakdown, 80TTA, 80TTB, 80E, 80G with category/cash/qualifying-limit handling, 80CCD(2) by employer type and Basic+DA, family-pension deduction under s.57(iia), and transcribed section 89 relief. All values remain OWNER-UNVERIFIED.

### 6.1 Implementation notes

- `packages/tax-engine/src/computation/deduction-handlers.ts` routes complex codes to dedicated handlers:
  - `80D`: self/family, parents, senior-citizen flags and preventive health check-up, with caps read from the release.
  - `80CCD(2)`: government (14%) and other-employer (10%) percentage of Basic + DA, subject to the aggregate employer-contribution ceiling.
  - `80TTB`: allowed only for `SENIOR`/`SUPER_SENIOR` taxpayers, capped at the release limit and the senior-citizen deposit-interest base.
  - `80E`: allowed equal to the interest claimed; warns if the recorded loan period exceeds eight years.
  - `80G`: category list, cash limit, donee evidence check, qualifying limit as a percentage of gross total income, and 100%/50% deduction percentages are all parameter-driven.
- `packages/tax-engine/src/computation/deductions.ts` applies the generic per-code cap/base rule for other allowed codes and enforces aggregate group caps (e.g., the s.80CCE cap across 80C/80CCC/80CCD1).
- `packages/tax-engine/src/computation/other-sources.ts` separates family-pension gross and senior-citizen deposit interest, and applies the s.57(iia) family-pension deduction before the other-sources total enters gross total income.
- `packages/tax-engine/src/computation/relief.ts` computes section 89 relief as a transcribed amount only; it does not yet compute the relief from Form 10E arrears.

**Required behaviour:**

- 80D: self/family, parents, senior-citizen limits and preventive health check-up sub-limit.
- 80CCD(1B): additional employee NPS cap.
- 80CCD(2): employer NPS based on Basic + DA and employer type.
- 80TTB: eligible senior-citizen deposit interest.
- 80E: education-loan interest with evidence and period tracking.
- 80G: donation categories, cash restrictions, donee evidence and qualifying limits.
- Family pension: section 57(iia) deduction.
- Section 89 relief: transcribed relief only until Form 10E computation is modelled.

**Engine rule:** eligibility and caps must be parameter-driven. The deduction catalogue may identify a provision, but its presence is not proof of eligibility.

**Golden scenarios:**

- 80D self/family below and above cap;
- 80D parents senior/non-senior combinations;
- preventive health check-up sub-limit;
- employer NPS government/private and old/new regime;
- 80TTB savings + FD interest for an eligible senior;
- 80E interest-only claim;
- 80G cash donation above the permitted cash limit;
- family pension old/new cap;
- section 89 relief with Form 10E reference.

## 7. Raw AIS, Form 26AS and prefill imports

**Current state:** imports use TaxSuite versioned contracts, not verified official layouts.

**Required behaviour:**

- Add raw parsers only through the DOC-003 extractor interface.
- Preserve the original file and SHA-256.
- Emit `PROPOSED` facts with source locators and confidence.
- Reject unknown layouts visibly; never shift columns silently.
- Pseudonymise or omit PAN/TAN/Aadhaar from logs and proposals unless the existing protected identity path explicitly requires it.
- Reconcile imported salary, interest, dividends, TDS/TCS and advance-tax credits against entered data.

**Implementation references:**

- `itr-wala` 26AS text parser and AIS schema/redaction helpers may be used as implementation references under MIT attribution.
- OpenTax validation material may be used as a checklist only after verification against official sources.

### 7.1 Raw import architecture (started)

A versioned raw-importer framework now sits alongside the TaxSuite contract adapters:

- `packages/document-ingestion/src/imports/raw-official-source.ts` — `RawLayoutRegistry`, `RawOfficialSourceExtractor`, `RawLayoutStatus` (`CANDIDATE`/`VERIFIED`/`DEPRECATED`) and identity-redaction helpers.
- `packages/document-ingestion/src/imports/raw-form26as-text.ts` — a `CANDIDATE` Form 26AS text adapter derived from the itr-wala `parse_26as.py` structure. It reads `^`-delimited detail rows, fails closed on header/row width mismatches, maps to the existing `FORM26AS.TDS_ENTRY` fact shape and is gated as `CANDIDATE_NOT_OFFICIAL_LAYOUT`.
- `packages/document-ingestion/src/imports/raw-ais-json.ts` — a `CANDIDATE` AIS JSON adapter derived from the itr-wala `ais_schema.py`/`redact_ais.py` structure. It reads `partB.sections[].elements[]`, maps whitelisted table titles to `AIS.*_ENTRY` fact shapes, skips inactive rows, takes the payer from the L2 drill-down and warns on unrecognised tables.
- `packages/document-ingestion/src/imports/raw-prefill-json.ts` — a `CANDIDATE` taxpayer prefill JSON adapter. It is deliberately narrow, reading only the identity-level fields already used by reconciliation (`PREFILL.NAME`, `PREFILL.RESIDENTIAL_STATUS`, `PREFILL.IDENTITY_CATEGORY`, `PREFILL.CITIZENSHIP`, `PREFILL.ASSESSMENT_YEAR`). PAN, date of birth, address and bank details are not read or stored; unknown sections are recorded as pointers only.
- Raw document types (`FORM_26AS_RAW`, `AIS_RAW`, `TAXPAYER_PREFILL_RAW`) are wired into import reconciliation.
- The production registry remains fail-closed: no verified raw layout is registered, so a real portal download is rejected with a visible reason until a CA-reviewed mapping exists.

**Files added/changed:**

- `packages/document-ingestion/src/index.ts` — added `documentType` to `ExtractionInput`; added `TEXT`/`HTML` source formats.
- `packages/document-ingestion/src/executor.ts` — maps `text/plain` and `text/html` MIME types.
- `packages/document-ingestion/src/factory.ts` — added `createRawOfficialSourceTestExecutor` (test-only).
- `packages/document-ingestion/src/imports/raw-official-source.ts`, `raw-form26as-text.ts`, `raw-ais-json.ts`, `raw-prefill-json.ts`, `raw-official-source.spec.ts`, `raw-ais-json.spec.ts`, `raw-prefill-json.spec.ts`, `fixtures.ts`.
- `packages/application/src/import-reconciliation-service.ts` — included raw document types in reconciliation.
- `THIRD_PARTY_NOTICES.md` — extended itr-wala attribution to cover the candidate adapter.

**Open until owner verification:**

- The Form 26AS text layout is a candidate, not a verified official mapping.
- AIS JSON and taxpayer prefill raw adapters are not yet implemented.
- Real authorised portal downloads are still rejected by the production registry.

## 8. Official business-validation coverage

**Required behaviour:**

- Convert the official ITR-1 validation PDF into a versioned validation catalogue.
- Keep schema validation and business validation separate.
- Each validation rule records source page/section, severity, JSON path and test case.
- Validation errors block export; warnings remain visible to the reviewer.

### 8.1 Implementation notes

A candidate business-rule wrapper is implemented in `packages/itr-adapters/src/portal-rules-business.ts`:

- Exposes `PORTAL_ARITHMETIC_BUSINESS_RULE`, a `@taxsuite/validation` `BusinessRule` that runs `checkPortalRules` from `portal-rules.ts`.
- Release metadata objects (`ITR1_VALIDATION_RULES_RELEASE`, `ITR4_VALIDATION_RULES_RELEASE`) pin the official document title, version, URL and retrieval date; the SHA-256 is empty and the mapping is owner-unverified (assumptions A-019/A-020/A-021).
- Maps every `PortalRuleViolation` to a `ValidationIssue` with severity `ERROR`, the JSON pointer and the release source string.
- Selects the ITR-1 or ITR-4 release based on `context.formCode`.
- The `Draft04ReturnValidator` can consume `PORTAL_BUSINESS_RULES` as candidate business rules; production rules remain empty until owner verification.

This is a coarse-grained wrapper (one rule for all arithmetic checks). A per-serial catalogue can be generated once the CA-approved PDF pages and test cases are available.

### 8.1a Per-serial catalogue (2026-11-28)

`packages/itr-adapters/src/validation-catalogue.ts` now carries the department's serial list for ITR-1 (339 Category A, 9 B, 1 D) and ITR-4 (399 A, 13 B, 2 D). The JSON is generated by `packages/document-ingestion/scripts/extract-validation-catalogue.mjs` from the archived PDFs and pinned to their SHA-256; a spec fails if the archived PDF changes.

- Serial, category and printed page are machine-extracted and contiguous-checked. The rule wording comes from the PDF text layer and rows can split imperfectly, so treat it as a finding aid and verify against the printed page (owner-unverified, A-019 to A-021).
- `ITR1_SERIAL_BUSINESS_RULES` splits the arithmetic wrapper into one `BusinessRule` per implemented serial (29 of the 339 Category A rules); `catalogueCoverage('ITR-1')` lists the 310 serials still uncovered, which need schedules not built yet (80G, 80D, TDS/TCS, exempt income, addresses and identity).
- ITR-4: `ITR4_SERIAL_BUSINESS_RULES` splits the checker the same way for the shared arithmetic (renumbered to the ITR-4 document) and the presumptive-income rules; `catalogueCoverage('ITR-4')` lists the serials still uncovered.
- Category B and D: `ITR1_CATEGORY_BD_BUSINESS_RULES` evaluates B2 to B9 and D1 from the payload as WARNING-level findings (`portal-rules-warnings.ts`). B1 (PAN-Aadhaar linkage) is checked by the portal against its database and cannot be read from the payload.

### 8.2 Initial coverage

- mandatory identity and filing-status fields;
- salary schedule totals;
- house-property schedule totals;
- Chapter VI-A schedule totals;
- TDS/TCS/challan consistency;
- bank account and verification fields;
- rounding tie-outs.

## 9. Safe ITR form router

**Required behaviour:**

- Return `ITR-1`, `ITR-2`, `ITR-4` or `UNSUPPORTED` with reasons.
- Never fall back to ITR-1 when another form is required.
- Consider income heads, number of house properties, capital-gain type, agricultural income, foreign income/assets, business/professional income, presumptive eligibility and total income.
- Show missing evidence separately from ineligibility.

### 9.1 Implementation notes

A pure advisory router is implemented in `packages/tax-engine/src/computation/form-router.ts`:

- Starts with all three Phase-B forms eligible and removes forms based on disqualifying facts.
- Removes `ITR-1` for: capital gains, more than one house property, house-property loss set-off/carry-forward, agricultural income above Rs 5,000, special-rate income, total income above Rs 50 lakh.
- Removes `ITR-4` for: capital gains, more than one house property, house-property loss, no presumptive income, total income above Rs 50 lakh.
- Returns `UNSUPPORTED` for foreign income/assets or regular business/professional income (ITR-3 / audit cases are outside Phase B).
- Selects the simplest eligible form in priority order `ITR-1` → `ITR-2` → `ITR-4`.
- Records missing evidence (e.g., unconfirmed residential status) separately from reasons.

The router does **not** set `case.itrFormCode`; it advises the preparer, who confirms the form separately.

### 9.2 Golden scenarios

- salary + one house property → ITR-1;
- more than one house property → ITR-2;
- LTCG 112A above the ITR-1 limit → ITR-2;
- eligible presumptive income → ITR-4 candidate;
- foreign income/assets → unsupported until modelled;
- audit/F&O → unsupported.

## 10. Test and release requirements

Every Phase B computation change must include:

- rule metadata and effective dates;
- source citation or `ASSUMPTION` entry;
- unit tests and boundary tests;
- deterministic property tests where the mechanism is reusable;
- differential scenarios where overlap exists;
- at least one owner-reviewable golden candidate;
- trace lines for every material amount;
- explicit blockers for unsupported facts;
- updated Verification Register entry.

## 11. Backlog mapping

| Workstream | Backlog items |
|---|---|
| Multiple employers / retirement exemptions | TAX-003A |
| Senior slabs / regime parameters | TAX-007A/TAX-007B |
| Wider deductions | TAX-005A/TAX-005B |
| Raw imports | IMP-001, DOC-003, REC-001/REC-002 |
| Business validation | ITR-003 |
| Form router | ITR-001/ITR-002A/ITR-002B/ITR-005 |
| Golden candidates | QA-001A/QA-001B/QA-001C/QA-002 |

## 12. Current open assumptions to close or carry forward

- A-002 multiple employers (implemented; owner-verify duplicate logic).
- A-003 record-only exemptions.
- A-011 senior/super-senior slabs (implemented; owner-verify age boundaries).
- A-014 expanded 80D caps and detail definitions (implemented; owner-verify).
- A-015 expanded employer NPS percentage and Basic+DA definition (implemented; owner-verify).
- A-016 unarchived source bytes for the in-code release.
- A-017 interest limitations.
- A-019 section 89 transcribed relief (implemented; owner-verify claim shape and cap).
- A-020/A-021 ITR-1 mapping simplifications.
- A-043 through A-048 newly introduced assumptions for 80CCD(1B), 80TTB, 80E, 80G, family pension and the 80CCE group cap.

Phase B should close these only with sources and owner-reviewed expected results; otherwise they remain visible assumptions.
