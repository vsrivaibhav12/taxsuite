# SVMD TaxSuite — Research Library v2

Derived from `SVMD_TaxSuite_Research_Library_v2.xlsx` (converted 15 November 2026). The XLSX workbook remains the authoritative source; this Markdown mirrors every populated sheet and cell.

Sheets: [Start Here](#start-here), [Official Sources](#official-sources), [ITR Utilities](#itr-utilities), [Statutory Forms](#statutory-forms), [Acts & Rules](#acts--rules), [Calculators](#calculators), [Inputs & Integrations](#inputs--integrations), [Competitor Benchmark](#competitor-benchmark), [Product Backlog](#product-backlog), [Automation Map](#automation-map), [Architecture & Data](#architecture--data), [QA Test Matrix](#qa-test-matrix), [Risks & Decisions](#risks--decisions), [Update Cadence](#update-cadence)

## Start Here

#### SVMD TaxSuite \| Research & Build Resource Pack

#### India income-tax preparation, filing, automation and product-design research \| Research cut-off: 13 November 2026

| What this pack is | A working source register and product blueprint for building an independent, CA-grade Indian income-tax preparation and filing platform. |
|---|---|
| What it is not | Not legal advice, a complete interpretation of every tax provision, an API access grant, or a verified reverse-engineering of vendor products. |
| Primary recommendation | Build a guided tax-preparation platform first: own the tax model, tax rules, review workflow and ITR adapters. Use official schemas and portal workflow. Pursue ERI/API access in parallel. |
| Critical transition | Maintain both Income-tax Act, 1961 / Rules, 1962 legacy processing and Income-tax Act, 2025 / Rules, 2026 processing. Choose the statute by the relevant period and transitional provision, not merely today's date. |
| Source hierarchy | Act and Finance Acts > Rules and Gazette notifications > CBDT circulars/notifications > notified forms/schemas/validation rules > portal FAQs/manuals > vendor marketing material. |

#### Read this first — key findings as at 13 November 2026

| No. | Area | Finding | See tab |
|---|---|---|---|
| 01 | AY 2026-27 ITR modules | The ITD AY 2026-27 download page lists current ITR 1–7 utilities, schemas, schema-change documents and validation PDFs. ITR-2 Excel utility v1.5 was updated 12-Nov-2026; common ITR 1–4 offline utility v1.2.5 was updated 16-Oct-2026. | ITR Utilities |
| 02 | Statutory forms | The portal publishes offline utilities for selected forms including 3CA/3CD, 3CB/3CD, 10B, 10BB, 15CA, 15CB, 3CEB, 29B, 29C, 15G/H, 15CC and Form V. New Act Form 145/146 utility is separately listed. | Statutory Forms |
| 03 | New tax framework | The 2025 Act and 2026 Rules apply from 1-Apr-2026. Legacy AY 2026-27 returns remain under the 1961 Act; TY 2026-27 income is under the 2025 Act. Transitional matters require section 536 and CBDT guidance. | Acts & Rules |
| 04 | Direct filing integration | Public ERI API specifications page still lists v1.1 with latest release 17-Nov-2021. Treat as a design reference only until the department confirms current sandbox specs, new-Act coverage and production access in writing. | Official Sources |
| 05 | Input data | AIS can be downloaded as PDF, JSON and CSV. Build robust import/reconciliation first; do not assume every external source has a public API. | Inputs & Integrations |
| 06 | Market expectations | Competitor product pages commonly advertise no-duplicate-entry flows, AIS/26AS/Form 16 imports, broker imports, bulk filing, ITR status, audit-report linking, Tally mapping, error locators and practice dashboards. | Competitor Benchmark |
| 07 | Best MVP | One guided client workspace, reusable internal tax data model, deterministic tax calculation, official JSON generation, schema/validation checks, CA review and manual portal upload. Direct API follows approved ERI access. | Product Backlog |

#### Immediate work plan

| # | Action | Owner | When |
|---|---|---|---|
| 1 | Download and archive current AY 2026-27 ITR utility, JSON schemas, schema-change docs and validation PDFs for ITR 1–7. | Tax research lead | Now |
| 2 | Download new and legacy Acts, Rules, Finance Act 2026, notifications, circulars and section/form comparison tools. | Tax research lead | Now |
| 3 | Ask ITD/ERI helpdesk for current Type 2 sandbox documentation, API coverage, eligibility and security/financial requirements. | Partner / product owner | Now |
| 4 | Create an anonymised library of 200–500 previously filed cases with source docs, expected computation, JSON and acknowledgement. | Tax team | Now |
| 5 | Build client master + document checklist + AIS/26AS/Form 16 and broker import before deep form UI. | Product / engineering | MVP |
| 6 | Separate law/rates from return schema; version tax rules by Act, effective dates and tax period. | Engineering + CA reviewer | Architecture |
| 7 | Run parallel computation against trusted software and human-reviewed results; zero unexplained differences before pilot. | QA + CA reviewer | Before live filing |
| 8 | Establish the application foundations: Zustand + React Hook Form + Zod for guided wizard UX, and Redis + BullMQ worker processing for OCR/import/reconciliation workloads; enforce server-side and official schema validation. | Engineering lead | Architecture |

## Official Sources

### Official source register

### Primary source URLs, what each gives us, how to use it, and limitations. Source status checked 13-Nov-2026.

| Owner | Resource | What it contains | Priority | How TaxSuite should use it | URL | Research note |
|---|---|---|---|---|---|---|
| ITD | ITR downloads / AY 2026-27 | Official utility catalogue for ITR 1–7, offline modules, Excel utilities, JSON schemas, schema changes and validations. | Critical | Build/maintain return adapters; archive each version and diff every update. | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Live catalogue; changes during filing season. Accessed 13-Nov-2026. |
| ITD | Statutory form downloads | Offline utilities, schemas and schema-change documents for selected statutory forms; page lets user select Act 1961 or Act 2025. | Critical | Build form-specific modules only after mapping forms and available mode. | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Filter by applicable Act. Not all forms are offline-enabled. |
| ITD | ITR offline utility manual | Official flow for download/prefill JSON, importing, preparing, exporting JSON and portal upload. | High | Mirror the external workflow; avoid cloning the department's binaries. | https://www.incometax.gov.in/iec/foportal/help/offline-utility | Some screenshots/text may be legacy; use current AY downloads as truth. |
| ITD | ITR offline utility FAQ | JSON workflow, validation/error behaviour, offline filing and import/export guidance. | High | Use to implement compatible export/import and user-facing error handling. | https://www.incometax.gov.in/iec/foportal/help/offline-utility-faq | Portal FAQ; recheck current version. |
| ITD | Statutory form offline manual | Official list and flow for forms supported by statutory form offline utility; prefill JSON, preview/export/submit. | Critical | Form engine reference for audit, remittance and related certificates. | https://www.incometax.gov.in/iec/foportal/help/offline-utility-statutory-forms | Lists only selected forms. |
| ITD | Statutory forms FAQ | Clarifies that not all forms are offline-enabled and describes validation/error files. | High | Maintain per-form online/offline mode metadata. | https://www.incometax.gov.in/iec/foportal/help/offline-utility-statutory-forms-faq | Availability may vary by form/Act. |
| ITD | ERI API specifications | Published Type-2 ERI API documents: login, add client, prefill, validate/submit, e-verify, acknowledgement. | Critical / blocker | Use only as integration blueprint until current sandbox and supported API version are confirmed. | https://www.incometax.gov.in/iec/foportal/api-specifications | Published v1.1 latest 17-Nov-2021. Not proof of current production support. |
| CBDT | Income-tax Act 2025 hub | Official hub to Act 2025, Rules 2026, Act/Rules comparison tools, transition FAQs, tutorials, tax reference tables and forms guidance. | Critical | Primary entry point for new-framework law content. | https://www.incometaxindia.gov.in/income-tax-act-202511 | New Act commenced 1-Apr-2026. |
| CBDT | Income-tax Act 2025 as amended by Finance Act 2026 | Primary law text for Tax Year framework. | Critical | Ingest as statutory source; rules should cite section/sub-section and amendment. | https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf | Official consolidated PDF surfaced in current search. |
| CBDT | Income-tax Rules 2026 | Rules made under the new Act; accessible from the new Act hub and Gazette notification. | Critical | Version rule logic separately from Act sections; track amendment notifications. | https://www.incometaxindia.gov.in/income-tax-rule-2026 | Hub route; verify latest Gazette amendments. |
| Gazette / CBDT | Income-tax Rules 2026 Gazette notification | Notified Rules 2026; foundational implementation rules. | Critical | Archive source PDF and all subsequent amendment notifications. | https://www.incometaxindia.gov.in/documents/81799/11848482/En-Notified-IT-Rules-2026-20-03-2026.pdf/a332bf2a-da14-8b94-dde2-5a2ea1428318?t=1773990110473 | Notified 20-Mar-2026; amendments must be layered. |
| CBDT | Income-tax Act 1961 as amended by Finance Act 2026 | Legacy Act reference for AYs and periods governed by the 1961 Act. | Critical | Use for legacy returns, assessments, appeals and transition; do not retire legacy logic. | https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_1961_as_amended_by_fa_act_2026-1-pdf | Check further post-FA amendments/notifications. |
| CBDT | Income-tax Rules 1962 landing page | Official legacy Rules reference route. | High | Maintain consolidated rules and amendment history; link each rule to notification. | https://www.incometaxindia.gov.in/income-tax-rules | Current amended text/notification sequence needs verification; do not rely on static old copy. |
| CBDT | Act 1961 vs Act 2025 comparison utility | Official section-level mapping/comparison route. | Critical | Seed migration crosswalk, then CA-verify every mapping and non-equivalent provision. | https://www.incometaxindia.gov.in/utility-to-check-provisions-of-income-tax-act-1961-vis-a-vis-income-tax-act-2025 | Comparison aid; statutory text prevails. |
| CBDT | Rules 1962 vs Rules 2026 comparison utility | Official comparison route for old/new rules. | High | Use to map rule and process changes, with reviewer sign-off. | https://www.incometaxindia.gov.in/utility-to-check-provisions-of-income-tax-rules-1962-vis-a-vis-income-tax-rules-2026 | Interactive route; may require direct browser access. |
| CBDT | Forms 1962 vs Forms 2026 comparison utility | Official form crosswalk route. | High | Use for form conversion and client history migration. | https://www.incometaxindia.gov.in/utility-to-check-forms-under-income-tax-rule-1962-vis-a-vis-income-tax-rules-2026 | Use together with notified forms and current download page. |
| CBDT | Interplay and Transition FAQs | 99-page CBDT guidance covering repeal/savings, tax payments, ITRs, forms, reassessment, TDS, appeals, loss carry-forward and NRI issues. | Critical | Make this a mandatory reference for mixed-year cases and legacy proceedings. | https://www.incometaxindia.gov.in/documents/d/guest/income-tax-document-faqs-on-interplay-and-transition | Guidance, not binding law; statutory provisions prevail. |
| CBDT | Forms under Rules 2026 FAQs/guidance | FAQs and guidance notes for new forms. | High | Build form dictionary and migration map; verify final rules and form notifications. | https://www.incometaxindia.gov.in/faqs-and-guidance-notes-on-forms-as-per-income-tax-rules-2026 | Educational guidance; law prevails. |
| CBDT | Finance Act 2026 | Annual amendments, rates and changes relevant to both frameworks and transition. | Critical | Maintain as a separate amendment package with effective dates. | https://www.incometaxindia.gov.in/documents/d/guest/finance-act-2026-pdf-1 | Use official Gazette/assent version if later amended. |
| CBDT | Circulars | Official circular archive. | High | Daily/weekly monitoring and rule-change triage. | https://www.incometaxindia.gov.in/circulars | Record circular no., date, subject, provision and effective date. |
| CBDT | Notifications | Official notification archive. | Critical | Monitor Rules, forms, rates, CII, due-date extensions and procedural amendments. | https://www.incometaxindia.gov.in/notifications | Record Gazette/notification no. and effective date. |
| CBDT | Tax Information & Services / Tax Tools | Official tax tools and reference hub; advertises 40+ analytical tools for income tax, TDS, HRA and related calculations. | High | Benchmark calculators and source tables; not a substitute for legal rules. | https://www.incometaxindia.gov.in/en/web/guest/tax-information-services | Includes multiple assessment years and both regimes. |
| ITD | Income Tax Calculator manual | Official basic and advanced calculator; compares old/new regimes and supports Acts 1961 and 2025. | High | Use as independent cross-check for common cases; build our deterministic engine separately. | https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/income-tax-calculator-um | Not a full replacement for edge-case computation. |
| ITD | AIS help | AIS is downloadable as PDF, JSON and CSV; includes TDS/TCS, SFT and other information; feedback facility. | Critical | Implement JSON/CSV imports and reported-vs-derived value comparison. | https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/ais-annual-information-statement | Taxpayer-authorised download/import unless approved API available. |
| ITD | AIS FAQ | AIS workflow, feedback and TIS-related details. | High | Build a workflow to flag mismatches and request taxpayer feedback. | https://www.incometax.gov.in/iec/foportal/ais-faq | Keep source as reported; don't overwrite it with a derived figure. |
| ITD | e-Proceedings manual / FAQ | Respond to defective notices, prima facie adjustments, 154 rectification, AO notices and clarification requests. | High | Phase-2 notice inbox, response document builder and due-date workflow. | https://www.incometax.gov.in/iec/foportal/help/respond-to-e-proceedings | Response needs explicit CA review and taxpayer authorisation. |
| ITD | e-Verify ITR guide | How returns are verified and status recorded. | High | Build verification pending alerts and acknowledgement tracking. | https://www.incometax.gov.in/iec/foportal/help/how-to-e-verify-your-e-filing-return | Verification channels can change. |
| ITD | Outstanding demand response | How users view and respond to outstanding demands. | Medium | Post-filing workflow and reconciliation with demand ledger. | https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/response-outstanding-demand | Do not auto-submit objections. |
| Protean | e-TDS/TCS RPU and file formats | New TY 2026-27 forms 138/140/144/143 and legacy 24Q/26Q/27Q/27EQ formats. | High | Keep in roadmap for TDS return preparation and FVU interoperability. | https://tinpan.proteantech.in/downloads/e-tds/eTDS-download-regular.html | Current published file formats vary by quarter/version. |
| Protean | e-TDS/TCS FVU / services | RPU/FVU supporting utilities and file validation ecosystem. | High | Add TDS module only after stable ITR MVP; use current file formats. | https://tinpan.proteantech.in/services/etds-etcs/ | Check the current FVU release/version before each filing season. |

## ITR Utilities

### AY 2026-27 ITR utilities & schemas

### Current status as displayed by the Income Tax Department on 13-Nov-2026. Do not use these versions for future AY/TY without checking the portal.

| Form | Eligibility / intended assessee | Period | Utility versions and latest release | Schema / validation artifacts | MVP priority | Official catalogue URL | Implementation notes |
|---|---|---|---|---|---|---|---|
| ITR-1 | Individuals meeting the prescribed resident/salary/property/other-source criteria (including specified 112A threshold). | AY 2026-27 | Common offline utility v1.2.5 (16-Oct-2026); Excel utility v1.2 (31-Jul-2026) | JSON schema 15-May to 30-Jun-2026; schema change doc v1.1; validation release 15-May-2026 | Critical | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Recheck page before each release; current ITR download catalogue is selected by AY. |
| ITR-2 | Individuals/HUFs without PGBP income. | AY 2026-27 | Common offline utility v1.2.5 (16-Oct-2026); Excel utility v1.5 (12-Nov-2026) | JSON schema 26-May to 13-Aug-2026; schema change doc v1.2; validation release 26-May-2026 | Critical | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Latest Excel utility updated 12-Nov-2026; most recent visible update at research cut-off. |
| ITR-3 | Individuals/HUFs with PGBP income. | AY 2026-27 | Common offline utility v1.2.5 (16-Oct-2026); Excel utility v1.4 (15-Oct-2026) | JSON schema 18-Jun to 30-Jun-2026; schema change doc v1.1; validation release 18-Jun-2026 | Critical | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Tie P&L / Balance Sheet / depreciation / audit report data to one internal model. |
| ITR-4 | Eligible resident individuals/HUF/firms (not LLP) under presumptive schemes, subject to thresholds/conditions. | AY 2026-27 | Common offline utility v1.2.5 (16-Oct-2026); Excel utility v1.2 (01-Sep-2026) | JSON schema 15-May to 30-Jun-2026; schema change doc v1.1; validation release 15-May-2026 | High | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Presumptive eligibility should be rule-driven; never infer from turnover alone. |
| ITR-5 | Persons other than individuals, HUFs, companies and ITR-7 filers. | AY 2026-27 | Offline utility v1.0.4 (30-Oct-2026); Excel utility v1.6 (29-Oct-2026) | JSON schema 07-Jul to 05-Aug-2026; schema change doc v1.1; validation release 07-Jul-2026 | High | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Core for firms, LLPs, AOPs and other entity clients. |
| ITR-6 | Companies other than companies claiming exemption under section 11. | AY 2026-27 | Offline utility v1.0.2 (04-Nov-2026); Excel utility v1.2 (30-Oct-2026) | JSON schema released 04-Aug-2026; validation released 04-Aug-2026 | Medium | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Include MAT, depreciation, tax audit and company schedules in future phase. |
| ITR-7 | Persons including entities required to file under legacy sections 139(4A)–139(4D). | AY 2026-27 | Offline utility v1.0.1 (16-Oct-2026); Excel utility v1.3 (15-Oct-2026) | JSON schema and validation released 09-Jul-2026 | Later | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Trust / institution workflows require dedicated form and exemption logic. |
| Common ITR 1–4 | One common desktop offline utility for ITRs 1, 2, 3 and 4. | AY 2026-27 | Common Offline Utility v1.2.5 for Windows and Mac (16-Oct-2026) | Use matching form-specific schema, change doc and validation PDFs. | Critical | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns | Download the common module and each ITR form's schema/validation artifacts separately. |

## Statutory Forms

### Statutory form & offline-module inventory

### The ITD supports only selected statutory forms in the offline utility. Check the Act selector, current form list and exact release before implementation.

| Form | Purpose | Act / framework | ITD-published module status | Source material | Priority | Official URL | Build notes |
|---|---|---|---|---|---|---|---|
| Form 3CA-3CD / 3CB-3CD | Audit report u/s 44AB and statement of particulars under legacy Act. | 1961 Act | Offline utility v1.5 (latest 02-Apr-2026); schema latest 01-Apr-2026; change doc v2.5. | ITD downloads; statutory form offline manual. | Phase 2 / core CA practice | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Strong candidate for integration with Tax Audit module and Tally data. |
| Form 10B | Audit report for specified funds/trusts/institutions under legacy Act, AY 2023-24 onwards. | 1961 Act | Utility v1.5 (latest 01-Apr-2026); schema latest 01-Apr-2026. | ITD downloads. | Later | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Separate older version exists up to AY 2022-23. |
| Form 10BB | Audit report for specified funds/trusts/institutions under legacy Act, AY 2023-24 onwards. | 1961 Act | Utility v1.5 (latest 01-Apr-2026); schema latest 01-Apr-2026. | ITD downloads. | Later | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Trust module requires eligibility and audit-type decision support. |
| Form 15CA | Information for payments to non-residents under legacy framework. | 1961 Act | Offline utility and schema listed on ITD page; exact current version should be rechecked. | Statutory form offline manual. | Phase 2 | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Equivalent new Act process is Form 145. |
| Form 15CB | Accountant certificate for specified remittances under legacy framework. | 1961 Act | Offline utility and schema listed on ITD page; exact current version should be rechecked. | Statutory form offline manual. | Phase 2 | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Equivalent new Act process is Form 146. |
| Form 145 | Information form for payments to non-resident / foreign company under new Act. | 2025 Act | Common Form 145/146 offline utility v1.1; first release 15-Apr-2026; latest 30-Apr-2026. | New Act download page and form manual. | Phase 2 | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms?field_income_tax_act_forms_target_id=2 | New Act equivalent of Form 15CA. Rules 2026 Rule 220 thresholds/process. |
| Form 146 | Accountant certificate for specified remittances under new Act. | 2025 Act | Common Form 145/146 offline utility v1.1; first release 15-Apr-2026; latest 30-Apr-2026. | New Act download page and form manual. | Phase 2 | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms?field_income_tax_act_forms_target_id=2 | New Act equivalent of Form 15CB. |
| Form 3CEB | Accountant report on international/specified domestic transactions. | 1961 Act | Utility v1.5 latest 01-Apr-2026; schema latest 23-Dec-2025; change doc v1.4. | ITD downloads. | Later | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Transfer pricing report module; extensive data collection required. |
| Form 29B | MAT book-profit report under legacy section 115JB. | 1961 Act | Schema latest 01-Apr-2026; change doc v1.5; utility status check on portal. | ITD downloads. | Later | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Company return/MAT phase. |
| Form 29C | AMT report for non-company persons under legacy section 115JC. | 1961 Act | Schema latest 01-Apr-2026; change doc v1.5; utility status check on portal. | ITD downloads. | Later | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms | Need new Act form mapping before implementation. |
| Forms 15G / 15H | Declarations for no/low tax deduction, with eligibility controls. | 1961 Act legacy forms | Listed in common statutory offline utility supported list. | Statutory form offline manual. | Phase 2 | https://www.incometax.gov.in/iec/foportal/help/offline-utility-statutory-forms | Design a reusable declaration and eligibility module. |
| Form 15CC | Quarterly statement by authorised dealer for remittances. | 1961 Act legacy form | Listed in common statutory offline utility supported list. | Statutory form offline manual. | Later | https://www.incometax.gov.in/iec/foportal/help/offline-utility-statutory-forms | Operationally specialised. |
| Form V | Declaration / form included in ITD supported offline forms list. | Legacy / confirm current applicability | Listed in common statutory offline utility supported list. | Statutory form offline manual. | Later | https://www.incometax.gov.in/iec/foportal/help/offline-utility-statutory-forms | Confirm exact form purpose and current scope before coding. |

## Acts & Rules

### Statutory library & transition map

### The two tax statutes must coexist in the software. Select by tax period and transitional law, not simply by current date.

| Law / reference | Framework | Primary material | Applicability | Product treatment | Official URL | Caveat |
|---|---|---|---|---|---|---|
| Income-tax Act, 1961 | Legacy Act | Current consolidated text surfaced as amended by Finance Act 2026. | Legacy Assessment Years and periods before 01-Apr-2026, plus saved proceedings and other transition matters. | Use for AY 2026-27 returns (FY 2025-26) and older historical cases. Do not retire this engine. | https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_1961_as_amended_by_fa_act_2026-1-pdf | Consolidated text plus amendments/notifications; check the actual issue-date law. |
| Income-tax Rules, 1962 | Legacy Rules | Official legacy Rules landing page + ongoing notifications/circulars; keep notification register. | Legacy Act cases and surviving/transition matters. | Need a controlled current consolidation; store amendment notifications as effective-dated patches. | https://www.incometaxindia.gov.in/income-tax-rules | A single fully consolidated current PDF was not verified in this research sweep. |
| Finance Act 2026 | Annual amendment package | Official Finance Act 2026 PDF. | Amendments and rates with their respective effective dates. | Separate rate/tax rule package; effective-date rules matter. | https://www.incometaxindia.gov.in/documents/d/guest/finance-act-2026-pdf-1 | Also record commencement and transitional effects. |
| Income-tax Act, 2025 | New Act | Official text as amended by Finance Act 2026; 536 sections / 16 schedules per CBDT transition FAQ. | From 01-Apr-2026; new Tax Year framework. | Build a distinct engine and section/form crosswalk. Tax Year replaces previous year/assessment year terminology. | https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf | CBDT transition FAQ explains old proceedings survive under section 536. |
| Income-tax Rules, 2026 | New Rules | Gazette notification dated 20-Mar-2026; 333 rules / 190 forms per CBDT transition FAQ. | Operational rules for new Act from 01-Apr-2026, subject to later amendments. | Rule engine must separately version reporting forms, deadlines and mechanics. | https://www.incometaxindia.gov.in/documents/81799/11848482/En-Notified-IT-Rules-2026-20-03-2026.pdf/a332bf2a-da14-8b94-dde2-5a2ea1428318?t=1773990110473 | Track amendments via notification feed. |
| Transition / repeal & savings FAQs | CBDT guidance | 99-page thematic compendium: transition philosophy, tax payments, ITRs, other forms, reassessment, TDS, appeals, losses and NRIs. | Mixed-year and continuing obligations across the changeover. | Make it a mandatory review checklist for any pre/post 01-Apr-2026 mixed case. | https://www.incometaxindia.gov.in/documents/d/guest/income-tax-document-faqs-on-interplay-and-transition | Guidance only; Act/Rules prevail. |
| Act section comparison | CBDT comparison utility | 1961 Act vs 2025 Act provision mapping tool. | Crosswalk and migration research. | Use to seed cross-reference, not to make automatic legal conclusions. | https://www.incometaxindia.gov.in/utility-to-check-provisions-of-income-tax-act-1961-vis-a-vis-income-tax-act-2025 | Every relevant mapping must be reviewed. |
| Rules comparison | CBDT comparison utility | 1962 Rules vs 2026 Rules comparison tool. | Crosswalk and migration research. | Map old rule dependencies to new rules/forms; flag deleted/changed provisions. | https://www.incometaxindia.gov.in/utility-to-check-provisions-of-income-tax-rules-1962-vis-a-vis-income-tax-rules-2026 | Browser access may be required. |
| Forms comparison | CBDT comparison utility | Forms under 1962 Rules vs 2026 Rules comparison. | Form renumbering and revised disclosures. | Build Act-specific form dictionary and migration map. | https://www.incometaxindia.gov.in/utility-to-check-forms-under-income-tax-rule-1962-vis-a-vis-income-tax-rules-2026 | Don't assume one-to-one form equivalence. |
| New Act FAQs and Tax Reference Tables | CBDT reference material | New Act FAQs, tax tutorials, tax reference tables, new forms guidance, brochures and videos. | Tax Year 2026-27 onward. | Index these by topic and link each internal rule to the authoritative law citation. | https://www.incometaxindia.gov.in/income-tax-act-202511 | Secondary explanatory material. |
| CBDT circulars & notifications | Ongoing amendments | Circular and notification archives. | All periods, as effective dates dictate. | Change-control feed: monitor, classify, assign reviewer, update rule release, run regressions. | https://www.incometaxindia.gov.in/notifications | Also monitor https://www.incometaxindia.gov.in/circulars |

## Calculators

### Calculator inventory: official tools + what we should build

### A calculator is not a set of static formulas. Every calculator must be Act-, year-, assessee- and fact-pattern-aware.

| Calculator / engine | Required capability | TaxSuite automation opportunity | Reference / authority | Priority | Implementation warning |
|---|---|---|---|---|---|
| ITD Income Tax Calculator | Basic + Advanced; compares old/new regime; supports Act 1961 AY and Act 2025 Tax Year; income heads, deductions and prepaid taxes. | Benchmark common calculations and generate independent comparison cases. | https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/income-tax-calculator-um | High | Portal calculator is not a complete legal engine for all edge cases. |
| ITD Tax Information & Services tools | CBDT describes 40+ tools for income tax, TDS, taxable HRA, and other calculations; multiple years and regimes. | Reference for calculator inventory and UX conventions. | https://www.incometaxindia.gov.in/en/web/guest/tax-information-services | High | Use each tool as a check, not as a legal source. |
| Income tax regime comparison | Side-by-side old/new regimes for eligible persons; regime elections and conditions differ by assessee and period. | Build a recommended comparison with assumptions, marginal rate and break-even deductions. | Official calculator manual above | Critical | Must encode eligibility, opt-out/election rules and business-income exceptions. |
| Salary taxable income | Salary components, exemptions, perquisites, employer contributions, standard deduction and relief. | Parse Form 16 and payroll data; explain why each component is included/exempt. | 1961/2025 Acts and corresponding Rules | Critical | Rules differ by tax year; never hard-code only one year. |
| House property | Self-occupied/let-out property, rent, municipal taxes, interest, loss limits, co-ownership and multiple properties. | Property wizard; collect rent, interest certificate, municipal taxes, ownership share. | Acts/Rules + ITD calculator | Critical | Property count/conditions and interest treatment are rule-sensitive. |
| Capital gains | Listed/unlisted equity, mutual funds, real estate, land/building, depreciable assets, bonds, crypto/VDAs and special cases. | Import broker/CAMS/KFintech files; transaction-level holding period, cost, indexation and rate engine. | Act/Finance Act/CII notifications and official schemas | Critical | Needs high-fidelity transaction ledger; special rates and cut-off dates matter. |
| Business / profession income | P&L adjustments, tax depreciation, disallowances, presumptive taxation, partner remuneration/interest and audit flags. | Tally ingestion; ledger mapping; book-tax adjustment schedule; 44AD/44ADA/44AE type rules in legacy model. | Acts/Rules, audit rules and Tally data | Critical | Keep accounting result separate from taxable result. |
| Depreciation / block of assets | Opening WDV, additions, disposals, put-to-use dates, half-year rules and rates. | Asset register import; calculate block-wise depreciation with source citation. | Act/Rules + rate tables | Critical | Version rate tables and transition rules. |
| Loss set-off & carry-forward | Head-wise current-year set-off, inter-head limits, carry-forward registers and expiry/return-filing conditions. | Carry forward assessed losses year-to-year; show utilisation waterfall and expiry. | Acts/Rules; transition FAQ | Critical | Must preserve origin year, type, expiry and timely-return conditions. |
| Deductions / exemptions | Chapter VI-A/legacy and equivalent new Act deductions; HRA/LTA, donations, insurance, NPS, education loan etc. | Eligibility checklist; evidence upload; disallow in regime or category where inapplicable. | Acts/Rules/Finance Act | Critical | No deduction should be suggested solely because a document is uploaded. |
| Rebate, surcharge & marginal relief | Tax slabs, special rates, rebate conditions, surcharge thresholds and marginal relief. | Calculate normal-rate and special-rate income separately; explain rebate/surcharge outcome. | Finance Act / annual tax-rate tables | Critical | Use effective date and category-specific rates. |
| Interest & fee engine | Late filing, advance-tax default/deferment, refund interest and filing fee (legacy and new Act equivalents). | Calculate instalment-wise interest; show month/part-month and tax base used. | Acts/Rules / tax payment FAQs | Critical | Do not reuse legacy section numbers/rates in new Act. |
| Advance tax estimator | Estimate total liability, TDS/TCS credits, due instalments and interest. | Quarterly projection based on actual income + forecast; alert shortfall. | Acts/Rules / ITD FAQ | High | Special rules and presumptive schemes need dedicated paths. |
| TDS/TCS rate calculator | Payment type, payee residency, PAN status, threshold, certificate and applicable tax year. | Create payment-level rule lookup with section/form ID and effective date. | Acts/Rules/Finance Act/notifications | High | TDS forms and data structures changed for TY 2026-27. |
| Relief for salary arrears / Form 10E legacy / new relief form | Arrears and eligible relief computation with comparative tax calculation. | Collect year-wise salary and past tax computations; generate prescribed annexure/form. | Applicable Act/Rules and form guide | Medium | New framework form mapping must be checked before coding. |
| MAT / AMT | Book profit or adjusted total income, credits and carry-forward registers. | Corporate/firm specialty module; link report forms and audit statements. | Act/Rules; Form 29B/29C legacy materials | Later | Build after ITR-5/6 and company accounting model. |
| DTAA / foreign tax credit | Residence, source, treaty, tax credit, foreign income and schedules. | Guided foreign income and tax credit worksheet with treaty reviewer checkpoints. | Act/Rules, treaty texts, Rule-based forms | Later | Do not allow AI to select treaty position without reviewer. |
| CII reference calculator | Cost inflation index table and asset acquisition/transfer year mapping where indexation is legally available. | Maintain CII as effective-dated reference table; tie to asset details and applicable regime. | CBDT CII notifications | High | Do not assume indexation applies universally. |
| TDS return / interest | Deductor-level tax liability, short deduction, late deposit, late filing and challan matching. | Cross-link to TDS module and challan ledger. | Protean RPU/FVU + Act/Rules | Later | Legacy Forms 24Q/26Q/27Q/27EQ; new forms 138/140/144/143. |

## Inputs & Integrations

### Input sources & integration design

### Collect once, normalise once, and reuse the same verified data across computation, audit schedules and ITR output.

| Input | Origin | Common format | Recommended integration | Priority | What to extract | Control / warning | Reference |
|---|---|---|---|---|---|---|---|
| AIS | Income Tax portal | PDF / JSON / CSV (confirmed by ITD). | Client-authorised download/import; API only where approved. | Critical | Reported values, TDS/TCS, SFT, other info; feedback/mismatch workflow. | Never silently overwrite reported vs derived amount. | https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/ais-annual-information-statement |
| TIS | Income Tax portal | Available through AIS/TIS account workflows; aggregate processed/derived values. | Import from taxpayer-authorised data package / approved integration. | High | Use as an aggregation signal and prefill cross-check. | Keep raw AIS transactions and TIS aggregates separately. | https://www.incometax.gov.in/iec/foportal/ais-faq |
| Form 26AS | TRACES / ITD portal | Client download / supported vendor or authorised flow. | Use authorised portal export / approved integration; don't assume a public API. | Critical | Tax credit reconciliation: TAN, section, amount, year, booking status. | Compare with AIS, Form 16/16A and tax challans. | https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/ais-annual-information-statement |
| ITD Prefill JSON | e-Filing / ERI | JSON through portal download or approved ERI prefill API. | API only after Type 2 ERI onboarding and current sandbox approval; otherwise client download/import. | Critical | Profile, prefilled schedules and available tax information. | Public API docs are dated 2021; current access unverified. | https://www.incometax.gov.in/iec/foportal/api-specifications |
| Form 16 / 16A / 16B / 16C | Employer / deductor / TRACES | PDF; extract structured tables; add manual review. | PDF parser + rules-based field mapping; preserve PDF source. | Critical | Salary, TDS, salary components and property transaction TDS. | Multiple employers; distinguish gross vs exempt vs taxable. | https://www.winmansoftware.com/products/ca-erp/ |
| Bank statements | Banks / client | PDF, CSV, XLSX, OFX where provided. | Import templates + parser; match interest certificates and ledger transactions. | High | Interest income, cash flows, business turnover, loan interest. | Not all bank credits are income; classify and confirm. | Internal source / client-supplied |
| Broker / mutual fund capital gains | Broker, CAMS, KFintech, depositories | XLSX/CSV/PDF; broker-specific exports. | Pluggable broker adapters; standard transaction model; security identifiers. | Critical | Sale/purchase dates, quantity, cost, STT, corporate actions, fees, F&O. | Vendor pages indicate broad broker imports; verify each source's current file format. | https://cleartax.in/taxcloud |
| Tally books | TallyPrime | XML through SVMD Tally Connector, Excel exports, TB and voucher data. | Use existing local stateless connector; normalise into TaxSuite accounts/schedules. | Critical for ITR-3/5/6 | TB, P&L, balance sheet, ledgers, vouchers, cash/bank, fixed asset data. | Tax adjustments stay in TaxSuite; Tally connector only extracts and normalises. | Internal SVMD architecture |
| Fixed asset register | Client ERP / books | Excel/CSV/Tally ledger. | Map asset, block, acquisition date, use date, additions/disposals and tax WDV. | High | Tax depreciation and block continuity. | Reconcile book depreciation vs tax depreciation. | Internal source / client-supplied |
| GST returns / e-invoice | GST portal / client files | Excel, JSON, reports from existing GST engine. | Use as cross-check for turnover, outward supplies, expenses and GST credits. | Medium | Turnover consistency, GST v tax books, expense ITC flags. | GST taxable value is not automatically income-tax turnover. | Internal SVMD GST engine |
| TDS/TCS certificates & challans | TRACES / NSDL / portal | PDF, CSV, TXT and challan records. | Importer + credit matching engine. | Critical | TDS/TCS credits and timing. | Check deductee PAN, period, section and booking status. | https://tinpan.proteantech.in/downloads/e-tds/eTDS-download-regular.html |
| Prior-year ITR / JSON / computation | Prior filing software / ITD | JSON, PDF, Excel, old vendor data exports. | Prior-year migration; carry-forward loss, asset and income continuity. | Critical | Personal details, losses, depreciation, tax credits, elections and recurring fields. | Do not blindly roll forward stale facts. | https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns |
| Foreign income / assets | Banks, brokers, custodians, employer | PDF/CSV/annual statements. | Questionnaire + manual upload + reviewer mapping. | Later | Foreign asset schedules, income, taxes, DTAA, residency. | High-risk specialist review; no auto legal conclusion. | Income-tax Act / Rules / treaty |
| Crypto / VDA reports | Exchanges / wallets | CSV/PDF/transaction export. | Wallet/exchange adapters; transaction-level traceability. | Later | Purchase, sale, transfer, fees, tax withholding and disclosures. | Use official CBDT crypto-asset guidance; high risk of incomplete history. | https://www.incometaxindia.gov.in/income-tax-act-202511 |

## Competitor Benchmark

### What popular Indian tax products train users to expect

### Feature summaries are taken from each vendor's own marketing/product pages. They are a benchmark of expected workflows, not independent product testing or an instruction to copy proprietary software.

| Product | Positioning | Publicly advertised capabilities | Vendor URL | Evidence note | Benchmark importance | Product lesson |
|---|---|---|---|---|---|---|
| Winman CA-ERP | Desktop / CA practice suite | Single-window computation; Tally trial balance import; balance sheet generation; ITR & 3CD linking; 26AS/AIS/TIS imports; Form 16 PDF; broker Excel; prior-year file import; error locator; alerts; MIS; ITR status; backup; billing; advance-tax and regime comparison. | https://www.winmansoftware.com/products/ca-erp/ | Vendor's own public feature page; not independently tested. | Very high | Single-entry data flow and spreadsheet-like input forms; deep Tally link. |
| Computax Professional | Professional tax suite | Income computation, deductions/loss set-off, e-filing, DSC, ITR-V, bulk refund status, 26AS import, rectification, add CA/approve audit, Aadhaar/EVC, e-verify, demand response, Form 10E/relief, error locator, prior-year roll-forward, partner remuneration transfer. | https://computax.in/product/income-tax-software | Vendor's own public feature page; not independently tested. | Very high | Wide post-filing automation and tax-office utilities. |
| Saral TaxOffice | Professional income-tax software | Assessee master, bulk filing and bulk status, ITR-V, tax payment/refund status, ITD integration, tax meter, tax/interest/late fee computation, audit report, Excel/XML imports, 26AS credit import and MIS. | https://www.saraltaxoffice.com/income-tax-software | Vendor's own public feature page; not independently tested. | High | Client/work-status tracking and filing throughput. |
| KDK Spectrum Cloud | Cloud CA practice / ITR platform | Bulk PAN onboarding, AIS/26AS auto-fetch, auto form selection, smart computation, old/new regime comparison, interest, ITR-1–6, filing status, acknowledgements, notices/orders, audit form linking, dashboard and workflow. | https://www.kdksoftware.com/itr-software/ | Vendor's own public feature page; ERI/scale claims are vendor assertions. | High | Cloud workflow, dashboards and bulk import. |
| ClearTax TaxCloud / Tax Experts | Cloud tax preparation platform | Bulk clients via JSON, multiple team logins, Form 16/26AS prefill, broker capital-gains reports, client dashboard, recommended ITR, edge-case checks, pay/file, computation & acknowledgement sharing, e-TDS and Form 16 tools. | https://cleartax.in/taxcloud | Vendor's own public feature pages; verify functionality/access plans in demo. | High | Client collaboration and broker adapters are important differentiators. |

## Product Backlog

### Recommended product backlog

### Prioritised functional scope. P0 is the first usable filing product; P1 adds CA-office efficiencies; P2 is the advanced suite.

| Priority | Feature | User outcome / scope | Inputs / dependencies | Control / design rule | Target stage |
|---|---|---|---|---|---|
| P0 | Client workspace & assessee master | One client/case per tax period; PAN/TAN/constitution/residential status; prior history; owner/reviewer; filing status; consent records. | Client master; prior ITR; engagement data. | Do not duplicate client identities across years; preserve client ID. | MVP foundation |
| P0 | Guided intake checklist | Questionnaire adapts to client type, residence, income heads and prior-year disclosures; requests missing docs automatically. | Client answers; previous year; document inventory. | Questions are rule-driven and answerable; never infer missing facts. | MVP usability |
| P0 | Guided wizard state & validation | Maintain multi-step intake/schedule state, conditional questions, resumable drafts and immediate field-level feedback. | Zustand; React Hook Form; Zod; shared TypeScript DTO contracts; server APIs. | Client validation improves UX only. Revalidate on server; official ITR JSON Schema and ITD validations remain authoritative for return output. | MVP foundation |
| P0 | Document inbox | Secure upload; document classification; duplicate detection; document versioning; source provenance. | PDF, XLSX, CSV, JSON, images. | No sensitive document emailed around as the workflow default. | MVP usability |
| P0 | Background job processing | Run OCR, PDF/table extraction, large imports, reconciliation and bulk generation outside request-response threads; expose progress, retry and failure status. | Redis + BullMQ; worker process; PostgreSQL job ledger; object/document references. | Idempotent jobs; bounded retries/backoff; timeout/resource limits; dead-letter/manual retry; correlation IDs. Redis is queue infrastructure, not the system of record. | MVP foundation |
| P0 | AIS/TIS/26AS importer | Import available taxpayer-authorised exports and map rows to internal fact model. | AIS JSON/CSV/PDF; TIS; 26AS. | Reported amount, derived amount, taxpayer feedback and reconciled amount are separate fields. | MVP high value |
| P0 | Form 16 / bank / broker import | Extract structured values and show source snippets plus confidence; human accepts each mapping. | Form 16 PDFs; bank statements; broker exports. | Low-confidence extraction goes to manual queue; no auto-final tax treatment. | MVP high value |
| P0 | Taxpayer and tax-period engine | Separate taxpayer category, residence, age, entity type, Act, tax year/AY and filing type. | Client master + period. | The statute selector is determined by date and transition rules; CA may override with reasons. | Architecture-critical |
| P0 | Core tax computation engine | Five heads, exemptions/deductions, special income, set-off/carry-forward, rates, rebate, surcharge, cess, credits, interest. | Normalised tax facts + effective-dated rules. | Deterministic; explainable; reproducible; no LLM arithmetic in production. | Architecture-critical |
| P0 | Old/new regime simulator | Compute both eligible regimes and show tax differences and trade-offs. | Tax facts, deduction proofs, elections. | Show assumptions and eligibility; don't recommend unavailable regimes. | MVP |
| P0 | ITR form selector | Rules-based recommendation of ITR type and filing category; explain disqualifying fact patterns. | Tax facts, entity type, residency, income heads. | Human may override, but system keeps reason/audit trail. | MVP |
| P0 | ITR schedule & JSON adapter | Map neutral tax model to per-form schema/version; support import/export and preserve optional fields. | Official schemas, schema change docs, return model. | One adapter per ITR/Act/AY/TY; keep schema version with the file. | MVP |
| P0 | Local validation & errors | JSON schema validation, required fields, cross-schedule totals, conditional fields, tax validations. | JSON schema + validations PDF + rules. | Return a field-level, plain-language correction; no silent data mutation. | MVP |
| P0 | CA review & approval | Maker-checker; notes; evidence; sign-off; locked approved snapshot; change comparison. | Computation, source evidence, validation output. | Any post-approval change invalidates sign-off and requires re-review. | MVP safety |
| P1 | Portal/manual upload tracker | JSON export, portal upload checklist, acknowledgement import, e-verify pending and processing status. | Approved JSON; acknowledgement PDF/status. | No portal scraping; respect taxpayer/ERI authorization. | Phase 1 |
| P1 | Tally connector | Fetch TB/P&L/BS/vouchers/ledger details from SVMD's local connector; map accounts to tax schedules. | Tally standard JSON. | Reconcile book totals and tax adjustments; preserve source company/period metadata. | SVMD differentiator |
| P1 | Tax audit integration | Map ITR/tax computation to 3CA/3CB-3CD; auto-fill repeated details and reconcile 3CD figures. | TB, books, asset register, tax adjustments, ITR model. | Auditor must review and approve professional conclusions. | Phase 2 |
| P1 | Post-filing status & notices | Acknowledgement, verification, processing, refund, demand, defective return and notice work queue. | Portal exports / approved ERI API. | Human review for every reply/rectification/appeal submission. | Phase 2 |
| P1 | Rule change control | Monitor Acts, Rules, Finance Acts, CBDT circulars/notifications, schema updates; review and publish versioned rule pack. | Official feeds/docs. | AI may identify changes; qualified reviewer approves each change. | Continuous |
| P2 | Type 2 ERI API connector | Login, add client/consent, prefill, validate, submit, e-verify, acknowledgement when approved. | Current ERI sandbox and production credentials. | Do not code to stale 2021 public specification without written confirmation. | After approval |
| P2 | TDS return module | Return data import, challan matching, validation, RPU/FVU export; new forms 138/140/144/143 and old formats. | Deductor master, challan ledger, payroll/AP data. | Must track TY/FY and quarterly format versions. | Later |
| P2 | Notice/appeal workbench | Notice OCR, issue classification, due date, evidence checklist, draft response and reviewed upload pack. | Notice PDFs, orders, client facts, previous submissions. | AI may draft summaries; CA signs legal position; no auto-submission. | Later |
| P2 | Client self-service portal | Client can answer questions, upload documents, view computation, approve, e-verify and view status. | Client invite and secure login. | Granular consent, per-client access and audit trail. | Later |

## Automation Map

### How to make filing elementary

### Automation should remove repetitive clerical work while making uncertainty visible. AI assists; legal and numeric decisions remain controlled.

| Stage | Automation | What it does | Inputs | Human / safety gate | Risk | Priority |
|---|---|---|---|---|---|---|
| 01 Intake | Client invites / annual checklist | Auto-create a personalised checklist from client type, prior-year data and known income heads. | Client master, prior ITR, answers | Rule-based checklist; client confirms all facts. | Low | P0 |
| 02 Document ingestion | Upload classification | Classify file as Form 16, AIS, 26AS, bank, broker, challan, financial statements, audit report, notice etc. | PDF/XLSX/CSV/JSON | AI classification suggestion + confidence; user confirms ambiguous files. | Medium | P0 |
| 03 Extraction | Structured data extraction | Extract Form 16 tables, AIS rows, broker transactions, bank interest and challan details in background workers; return progress and extracted data for review. | Documents + parser/OCR workers; Redis/BullMQ queue; object/document references | Retain raw file and source page/row; idempotent jobs, bounded retries and manual retry for failures. | Medium | P0 |
| 04 Reconciliation | AIS vs books vs ITR inputs | Identify unmatched TDS, salary, interest, dividend, property sale, securities trades and SFT. | AIS/TIS, 26AS, books, client evidence | Reconciliation output is exceptions + explanations, not auto-adjustments. | Medium | P0 |
| 05 Clarifications | Ask only unresolved questions | Generate targeted client questions from gaps or conflicting evidence, with choices or upload requests. | Reconciliation exceptions | Do not ask already answered questions; preserve response provenance. | Low | P0 |
| 06 Computation | Tax engine calculations | Compute tax, rates, losses, deduction limits, interest and compare regimes. | Validated facts + versioned rules | Pure deterministic functions; independent QA; show formula trace. | High | P0 |
| 07 Form mapping | ITR type and schedule routing | Select appropriate ITR and populate the correct schedules from the internal model. | Tax facts + rule/form map | Rule-driven decision with override reason and reviewer sign-off. | High | P0 |
| 08 Validation | Schema and cross-schedule checks | Run local JSON schema, portal validation and logical checks; translate errors into actionable language. | Official schema/validation docs | Versioned rules; don't make guessed corrections silently. | High | P0 |
| 09 Review | Maker-checker and materiality queue | Highlight high-risk amounts, unusual capital gains, loss changes, regime selection and manual overrides. | Computation + evidence | No return submission without explicit human approval. | Low | P0 |
| 10 Filing | Export / submit | Initially export JSON for portal workflow; Type 2 API submission only after ERI approval and current specs. | Approved return + portal/ERI | Never automate login/OTP/DSC outside approved flows; secure credentials. | High | P1/P2 |
| 11 Verification | E-verification tracking | Create due-date reminders, status chase and acknowledgement download/import. | Filing acknowledgement/status | Client completes OTP/EVC or approved flow; store transaction IDs. | Low | P1 |
| 12 Post-filing | Processing/refund/demand | Monitor acknowledgement, processing result, refund, demand and notice status; alert owner. | Portal data / approved integration | No automatic reply to notices; assign reviewer and due date. | Medium | P1 |
| 13 Law update | Change intelligence | Monitor Gazette, Finance Act, CBDT circulars/notifications, rules, CII and schemas. | Official update sources | LLM summaries are triage only; CA reviewer approves rule change and tests. | Medium | Continuous |
| 14 Tally link | Book import and tax mapping | Fetch accounting data through SVMD local connector, map TB to schedules, detect unmapped ledgers. | Tally connector data | Connector only extracts; tax classification remains reviewable in TaxSuite. | Medium | P1 |
| 15 Practice operations | Work allocation and billing | Assign maker/reviewer, due dates, client follow-ups, billing and MIS. | Case status and timesheets | Role-based permissions and event history. | Low | P1 |
| 16 Async orchestration | Job lifecycle and workload isolation | Queue heavy OCR, imports, reconciliation, bulk JSON generation and scheduled tasks; show queued/running/succeeded/failed status and progress. | Redis + BullMQ; isolated worker processes; PostgreSQL job ledger and audit events. | Use idempotency keys, retries with backoff, dead-letter/manual replay, timeouts and correlation IDs; do not use Redis as the only durable record. | Medium | P0 |

## Architecture & Data

### Reference architecture for TaxSuite

### Designed for an initial small, maintainable application and future direct filing; no dependency on ERI approval for the core preparation product.

| Layer | Component | Responsibility | Data boundary | Design principle |
|---|---|---|---|---|
| Presentation | React / Next.js + Zustand + React Hook Form + Zod | Guided client workspace, multi-step wizard state, conditional income schedules, resumable drafts and client-side field validation. | Zustand manages shared workflow/UI state; React Hook Form manages forms; Zod validates client inputs and shared TypeScript DTOs. UI state is not the source of truth. | Client validation is for UX only; all inputs are revalidated server-side. ITD JSON Schema and published validations remain authoritative for return payloads. |
| Application | Node.js / TypeScript modular monolith + worker process | Case management, domain services, API orchestration, permissions and dispatch of long-running tasks to background workers. | Keep request handlers responsive; separate worker process handles CPU-/I/O-heavy document and batch workloads. | Avoid microservices initially; workers can be a separate process/deployment from the same modular codebase. |
| Core tax domain | Neutral internal tax model | Represent client, period, income, assets, deductions, credits, losses and elections without ITR-specific field names. | Schema versioned independently from department ITR schema. | Do not bind core tax logic to ITR-2/3 input screens. |
| Rules | Versioned rule registry | Tables for slabs, rates, limits, eligibility, exemptions, deadlines, CII, interest, surcharge etc. | Act, tax year/AY, effective_from/to, source citation, reviewer, release version. | Each value has statutory/source lineage. |
| Computation | Deterministic calculation engine | Pure functions per head / relief / set-off / tax computation with trace output. | Validated tax facts + rule package. | No generative model for final tax arithmetic. |
| Form adapters | ITR / statutory form adapter layer | Map neutral internal model to each form schema and version; generate JSON. | Official JSON schema, schema-change doc and validation PDF. | Separate adapter for each form + Act + period + schema version. |
| Validation | Schema and business validator | JSON Schema, cross-field, tax arithmetic, mandatory disclosure and portal error mappings. | Official artifacts + internal validation library. | Separate blocking errors, warnings and reviewer questions. |
| Documents | Encrypted document service | Store original docs, extracted data, versions, source coordinates and access logs. | Client uploads and authorised retrieval. | Retention, access and deletion policies to be documented. |
| Integrations | Adapters | Tally connector, AIS/26AS, bank, broker/CAMS, Protean TDS, ERI API when approved. | Source-specific files/APIs. | No scraping or credential sharing as a substitute for official access. |
| Workflow | Case state machine | Draft → waiting for documents → data review → computation → CA review → approved → filed → verified → processed. | Role, timestamps and event log. | Any data change after approval reopens review. |
| Security | Identity / encryption / audit | MFA, least privilege, encrypted transport/storage, tenant/client boundary, key management, backups. | Firm/user/device identity. | Security review before production; no raw secrets in logs. |
| AI assistance | Document/exception copilot | Classify documents, extract data, suggest mapping, explain errors and draft client questions. | Source evidence and tax rule citations. | Every suggestion shows evidence/confidence; human confirms material outputs. |
| Async processing | Redis + BullMQ job queue and isolated workers | OCR/PDF parsing, table extraction, bulk spreadsheet imports, AIS/26AS reconciliation, large report/JSON generation, scheduled reminders and approved API batch jobs. | PostgreSQL stores durable job records and audit state; Redis coordinates queue execution. | Use idempotency keys, bounded retries/backoff, timeouts, progress, failed-job queue and manual replay; Redis is not the system of record. |
| Frontend validation | Zod + React Hook Form + shared TypeScript contracts | Immediate field-level validation, conditional wizard questions, section completeness and resumable drafts. | UI and API DTO contracts; server-side validation services. | Never trust browser state; server revalidates and applies tax rules. Zod is not a substitute for official ITR JSON Schema/ITD validation. |

## QA Test Matrix

### Minimum quality and test coverage

### Do not pilot live return filing until high-impact computation, form and validation tests are signed off.

| Test area | Scenario coverage | Acceptance criterion | Test evidence | Severity |
|---|---|---|---|---|
| Tax period / law routing | AY 2026-27 old Act; TY 2026-27 new Act; legacy assessments/appeals after 1-Apr-2026. | Correct statute, form and terminology selected; transition cases flagged. | Golden cases + section 536 reviewer scenarios | Critical |
| Taxpayer classification | Individual, HUF, firm, LLP, company, trust; resident/RNOR/non-resident; age categories. | Right regime, thresholds, ITR type and schedules. | Combinatorial tests | Critical |
| Salary | Multiple employers, perquisites, exempt allowances, employer contributions, arrears, Form 16 differences. | Correct gross/taxable salary, relief and TDS reconciliation. | Form 16 historical cases | Critical |
| House property | Self-occupied, let-out, multiple properties, co-ownership, vacancy, municipal taxes, housing interest. | Correct income/loss and schedule disclosures. | Return + certificate cases | Critical |
| Capital gains | Listed/unlisted shares, MF, real estate, inherited assets, gifts, corporate actions, F&O, crypto, special rates. | Transaction ledger agrees to computation and schema; losses and holding periods correct. | Broker files + independently recalculated transactions | Critical |
| Business/profession | 44AD/44ADA/44AE, normal books, partner remuneration, depreciation, disallowances, audit cases. | Correct PGBP computation, ITR-3/4, audit applicability and schedules. | Tally TB, P&L, audit cases | Critical |
| Loss set-off | Current losses, brought-forward loss, multiple heads, expired/unfiled returns, intra/inter-head limits. | Correct set-off ordering, carry-forward and expiry. | Historical multi-year chain | Critical |
| Tax rates / rebate | Slabs, standard deduction, rebates, special rate income, surcharge, marginal relief, cess. | Tax matches approved calculations to rupee-level tolerance/rounding specification. | Regime/category/year matrix | Critical |
| Interest and fees | 234A/B/C etc. legacy and new Act equivalents; payment dates and instalments. | Correct period, month rounding, base amount and effective provision. | Payment timeline cases | Critical |
| Tax credits | AIS vs 26AS vs Form 16 vs challan vs books. | No duplicated TDS/TCS; mismatch remains visible; credits only accepted after reconciliation. | Source conflict cases | Critical |
| Schema compatibility | Import/export each ITR JSON schema release; conditional fields; null/empty/zero; Unicode. | Valid JSON accepted by own validator and ITD utility/portal. | Schema fixture regression | Critical |
| Portal validation | Official validation PDFs and error codes; warnings vs blocking errors. | Every known error mapped to user-readable field/action. | Validation test catalogue | Critical |
| Audit / forms | 3CA/3CB-3CD, 10B/10BB, 145/146 and later statutory form set. | Totals reconcile with underlying computation and correct Act form selected. | Form JSON and manual test | High |
| Security / privacy | Client access, staff roles, reviewer sign-off, document links, backups, export and audit events. | No cross-client access, no secrets in logs, recovery works. | Penetration/security tests | Critical |
| Regression | Every approved tax rule/schema update. | All golden cases re-run and diff reported before release. | Automated CI pipeline | Critical |

## Risks & Decisions

### Risks, gaps and decisions to close

### Open items are deliberately surfaced rather than hidden. A tax product is only as trustworthy as its update and control process.

| Risk / open issue | Why it matters | Mitigation / next action | Severity | Status |
|---|---|---|---|---|
| Public ERI API specs are stale | Published ERI API v1.1 latest release date is 17-Nov-2021; current endpoints, auth and new Act support not proven. | Obtain current sandbox specs in writing; proceed with JSON/manual upload MVP. | Critical | Open |
| New Act transition complexity | New Act commenced 1-Apr-2026; old law still governs prior AYs and transitional matters; section 536 savings. | Separate legal engines and period routing; tax reviewer signs transition matrix. | Critical | Design requirement |
| Offline module changes | AY 2026-27 utility and schemas are updated during season; versions may not match. | Automated weekly check; archive versions; schema diff; regression tests. | Critical | Continuous |
| Law/rule updates | Finance Acts, notifications, circulars, rules and judicial interpretation can change outcomes. | Rule change committee, source lineage, approval and release management. | Critical | Continuous |
| AI extraction errors | PDF parsing/OCR/model can misread amounts, PANs, dates and tables. | Evidence trace, confidence threshold, human confirm for critical values. | High | Design requirement |
| AIS/26AS mismatch | Reported values can differ from books, TIS and client evidence. | Reconciliation workbench; preserve every source and outcome reason. | High | MVP |
| Client data security | PAN, bank, salary, capital gains, personal and business information is highly sensitive. | Baseline engineering controls: MFA, encryption, least-privilege access, event logs, backups, recovery testing and staff-device controls. | Critical | Before pilot |
| Portal / credential misuse | Unapproved automation or storage of login credentials/OTP creates security and terms risks. | Use official ERI integration or manual portal upload. Do not implement scraping/OTP capture. | Critical | Design requirement |
| Vendor feature claims | Public product pages are marketing statements; features, plans and actual reliability may differ. | Validate with demos and structured test scripts; no copied code/assets. | Medium | Before roadmap lock |
| Incomplete historical legislation | Old rules/notifications/circulars are scattered; static copies become stale. | Build a versioned authority register and record as-of date for every rule. | High | Ongoing |
| New Act filing schema availability | New Act forms are available for some statutory forms, but current ITR page at research cut-off is an AY 2026-27 catalogue. Future TY return schema availability must be watched. | Do not infer future TY ITR schema from old AY module; monitor official releases. | Critical | Open |
| Long-running workloads block application requests | OCR, PDF parsing and large imports can starve the Node.js request process, causing slowdowns, timeouts and failed user sessions. | Use Redis + BullMQ with separate workers, durable PostgreSQL job records, idempotency, bounded retries, timeouts, progress tracking and failure replay. | High | Architecture requirement |

## Update Cadence

### How the legal and technical source library stays current

### A stale tax-rule table or ITR schema is a production defect. Assign ownership and review frequency.

| Source stream | Review cadence | Owner | What to record | Release control |
|---|---|---|---|---|
| ITD ITR utility / schemas / validations | Weekly during filing season; monthly otherwise | Tax technical lead + engineering | Utility version, schema checksum, change document, validation PDF, release date | Diff fields and validation logic; run ITR schema fixture suite; publish compatible adapter release. |
| CBDT notifications / circulars | At least weekly; daily during Finance Bill / filing deadline periods | Tax research reviewer | Document no., date, subject, Act/rule/form, effective date, affected engines | Create impact assessment and rule change ticket; no automated deployment. |
| Finance Act / budget | On Bill, enactment, commencement and clarifications | Partner + tax technical reviewer | Proposed vs enacted change, effective year and category | Build new rules behind period flags; do regression and sign off. |
| CII / tax tables / interest rates | At each official notification; annual start-of-year review | Tax technical lead | Table name, source notification and effective period | Update rate/reference tables and run calculation matrix. |
| ERI API / sandbox | Before integration sprint and each major portal release | Integration owner | Spec version, base URL, auth, certificates, rate limits, supported forms/years | Re-test contract and end-to-end sandbox flows; do not assume backward compatibility. |
| Protean RPU / FVU | Before each quarter and each TY/FY format release | TDS module owner | Form number, quarter, file structure, utility version and checksum | Update file builder and fixture validation. |
| Vendor features / UX | Twice a year; before major design decisions | Product owner | Feature, observed in demo, pricing/plan, source and date | Use as benchmark; independently test and avoid copying proprietary design/code. |
