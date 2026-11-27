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

**Current state:** the engine blocks `MULTIPLE_EMPLOYERS_UNSUPPORTED`.

**Required behaviour:**

- Accept more than one salary item when each employer is distinct.
- Aggregate gross salary and professional tax only after employer identity is normalized.
- Apply the standard deduction once per taxpayer, not once per employer.
- Keep employer-level provenance and TDS separate for reconciliation.
- Continue to block duplicate employer entries that appear to be the same employer unless the preparer confirms they are separate employments.

**Input model:**

- employer name;
- employer TAN where available;
- employment period;
- gross salary components;
- professional tax;
- source document and source reference.

**Golden scenarios:**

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

**Current state:** old-regime slabs are for an individual below 60; assumption A-011 remains open.

**Required behaviour:**

- Derive age category from confirmed date of birth and the relevant statutory date.
- Apply the correct old-regime basic exemption and slab table.
- Keep new-regime slabs age-independent.
- Apply senior-citizen advance-tax exemption only when the statutory conditions are met.

**Golden scenarios:**

- age 59/60 boundary;
- age 79/80 boundary;
- senior citizen with and without business income for advance-tax interest;
- old-regime rebate interaction at the senior basic-exemption boundary.

## 6. Wider Chapter VI-A deductions

**Current state:** the release models 80C, 80D, 80TTA and 80CCD(2) with simplified caps.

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

## 8. Official business-validation coverage

**Required behaviour:**

- Convert the official ITR-1 validation PDF into a versioned validation catalogue.
- Keep schema validation and business validation separate.
- Each validation rule records source page/section, severity, JSON path and test case.
- Validation errors block export; warnings remain visible to the reviewer.

**Initial coverage:**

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

**Golden scenarios:**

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

- A-002 multiple employers.
- A-003 record-only exemptions.
- A-011 senior/super-senior slabs.
- A-014 simplified 80D.
- A-015 simplified employer NPS percentage.
- A-016 unarchived source bytes for the in-code release.
- A-017 interest limitations.
- A-019/A-020/A-021 ITR-1 mapping simplifications.

Phase B should close these only with sources and owner-reviewed expected results; otherwise they remain visible assumptions.
