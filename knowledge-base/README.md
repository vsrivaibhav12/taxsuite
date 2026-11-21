# SVMD TaxSuite — AI Knowledge Base

**Snapshot:** 15 November 2026  
**Purpose:** Source-controlled legal and technical knowledge base for an AI coding agent building SVMD TaxSuite.  
**Owner:** SVMD & Associates  
**Jurisdiction:** India — direct tax / income-tax ecosystem.

## What this package is

This is a RAG-ready source map and implementation knowledge base. It contains the legal routing rules, source hierarchy, system instructions, ITR schema inventory, transition notes, computation engineering standards, document-processing guidance, test strategy, source manifest and source-fetch tooling. It also includes the latest TaxSuite engineering starter pack and project documents available at build time.

## Important limitation — do not mistake the index for the complete statute library

The research environment could verify the official URLs, titles, release labels and extracted contents of the principal Acts, Rules, ITR schemas, validation manuals and selected official references. It could **not** retrieve all original PDF/ZIP binaries into this package because the runtime did not have reliable outbound download access. Therefore:

- The statutory Acts, Rules, Gazette notifications, forms, schemas, validations and utilities are **indexed by official source URL**, not represented as fully embedded legal text unless a file is physically present in the relevant folder.
- Run `python tools/fetch_official_sources.py` on an internet-connected, authorised workstation to retrieve direct-download sources, calculate SHA-256 hashes and produce a download log.
- Open the relevant official landing pages for page-based sources; many are dynamic catalogues. Archive the exact files actually relied on.
- The Income-tax Rules, 1962 consolidated source and full amendment chain, the standalone enacted Finance Act 2025 text, and the current new-Act Tax Year ITR schemas/API documentation remain explicit research gaps. Do not infer they have been fully collected.

A tax software knowledge base can never be declared permanently complete: new Finance Acts, rules, notifications, circulars, court decisions, schema releases and portal validations appear over time. This package establishes a controlled method to keep it current.

## Start here

1. `11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md` — copy this into the coding AI's system/project instructions.
2. `11_AI_Operating_Instructions/LEGAL_ROUTING_AND_RULE_RELEASES.md` — select the law framework and applicable effective date.
3. `10_Source_Register/source_manifest.json` — machine-readable source catalogue.
4. `10_Source_Register/SOURCE_HIERARCHY.md` — legal authority and conflict handling.
5. `01_Legislation/LEGISLATION_COVERAGE.md` and `02_Rules/RULES_COVERAGE.md` — what is present, what is missing.
6. `04_Forms_and_Schemas/AY_2026_27/ITR_SCHEMA_CATALOG.md` — current AY 2026-27 source inventory.
7. `13_Project_Baseline/` — TaxSuite spec v2, backlog v2, architecture and engineering starter pack.

## Existing product scope / baseline

- First production target: AY 2026-27 under Income-tax Act, 1961 / Rules 1962.
- Initial ITRs: ITR-1 and ITR-2; then ITR-4 and ITR-3 as separately gated increments.
- Tax Year 2026-27 under Act 2025 / Rules 2026 is a separate framework and requires its own forms/schema validation before it is enabled.
- Manual preparation, official JSON generation and manual portal filing first. ERI API remains disabled until current API documentation, credentials, approvals and sandbox access are confirmed.
- Technical architecture is controlled by Technical Specification v2 and Engineering Starter v2; earlier versions are archived/reference only.
- DPDP-specific implementation work is intentionally out of scope at the user's direction. Do not silently expand this scope; baseline security and confidentiality controls remain applicable.

## Folder map

| Folder | Purpose |
|---|---|
| `01_Legislation` | 1961 Act and 2025 Act primary-law source inventory |
| `02_Rules` | 1962 and 2026 Rules plus amendment coverage |
| `03_Finance_Acts` | Finance Acts / annual amendments |
| `04_Forms_and_Schemas` | AY 2026-27 ITR schemas, validation documents and change notes |
| `05_New_Act_Forms_2026` | Form 26, 145, 146 and new forms research |
| `06_Circulars_Notifications` | CBDT circulars, notifications and Gazette amendment register |
| `07_Transition_Guidance` | Section 536 savings, transition FAQs and examples |
| `08_ERI_and_Technical_Specs` | ERI / API and portal technical documentation |
| `09_Calculators_and_Reference_Tables` | Official calculator, tax rates, thresholds, RPU/FVU references |
| `10_Source_Register` | Machine-readable source manifest and provenance |
| `11_AI_Operating_Instructions` | Agent system prompt, legal routing, rule and coding protocols |
| `12_Competitor_and_Workflow_Research` | Workflow benchmarks and automation boundaries |
| `13_Project_Baseline` | Approved technical spec, backlog, playbook, research workbook and starter files |

## Required workflow whenever coding a tax rule

1. Identify taxpayer type, relevant income period, AY/TY, law framework, and filing form.
2. Retrieve primary Act and relevant Rules in effect for the period.
3. Retrieve Finance Act amendments and commencement clauses.
4. Retrieve relevant notifications, circulars, orders and judicial authorities; determine status and applicability.
5. Retrieve the form instructions, notified form, schema, validations and schema-change note for the exact filing year.
6. Write a rule metadata record and tests before production code.
7. Obtain CA/domain review before releasing the rule package.

## No unsupported assertions

If a source is unavailable, stale, ambiguous, contradictory or incomplete, mark it `UNVERIFIED` / `NEEDS_CA_REVIEW`; do not fill the gap using model memory. See `11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md`.
