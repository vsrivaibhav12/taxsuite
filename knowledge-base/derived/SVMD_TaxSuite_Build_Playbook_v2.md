# SVMD TaxSuite — Research Library & Build Playbook v2

> Derived from `SVMD_TaxSuite_Build_Playbook_v2.docx` for agent retrieval. The original DOCX remains authoritative. Converted 2026-11-15; wording preserved.

A practical blueprint for an independently developed Indian income-tax preparation, computation and filing platform.

**Prepared for**: SVMD & Associates
**Research cut-off**: 13 November 2026

> **Core recommendation** — Build the tax preparation product first: own the client workflow, internal tax data model, deterministic computation engine, return adapters and review controls. Use official schemas and manual JSON upload while the ERI/API route is confirmed.

## What is inside

- Official ITR utilities, JSON schemas, schema-change documents and validation references
- The 1961 Act / 1962 Rules and 2025 Act / 2026 Rules library
- Statutory form offline utilities, tax calculators and source-data connectors
- Winman, Computax, Saral, KDK and ClearTax feature benchmark
- Automation blueprint, architecture, MVP backlog, QA controls and unresolved risks

## 1. Executive recommendation

The target should not be a visual clone of Winman or Computax. It should be a controlled tax workflow platform: source documents enter once, verified tax facts are stored once, calculations are explainable, and the same internal data is reused for ITR schedules, tax audit forms and post-filing work.

| Decision | Recommendation |
|---|---|
| Product ambition | Build for SVMD first, then commercialise after internal reliability is proven. |
| First filing route | Generate department-compatible JSON and submit through the normal portal workflow. Keep the ERI connector behind an integration boundary. |
| Legal architecture | Maintain separate versioned engines for the Income-tax Act, 1961 / Rules, 1962 and Income-tax Act, 2025 / Rules, 2026. |
| Software shape | React / Next.js frontend + Node.js / TypeScript modular monolith + PostgreSQL + deterministic rule/calculation libraries. |
| Quality gate | Create an anonymised golden library of 200–500 historical returns and independently approved computations before live use. |

> **Critical transition** — The Income-tax Act, 2025 and Income-tax Rules, 2026 took effect from 1 April 2026. AY 2026-27 (income earned in FY 2025-26) remains a legacy Act return; income earned in FY 2026-27 is Tax Year 2026-27 under the new Act. Transitional provisions preserve old-law matters. See the official transition FAQ.

### What the department already gives us

The Income Tax Department publishes a practical set of technical artefacts: ITR offline utilities, Excel utilities, JSON schemas, schema-change documents, validation PDFs, statutory-form utilities and an ERI API specification. We should use these published interfaces as the compatibility contract for our own output—not reverse-engineer the department's executable utilities.

- AY 2026-27 downloads include common ITR 1–4 offline utility v1.2.5 (latest 16-Oct-2026) and separate ITR 5, 6 and 7 modules.
- Form-specific JSON schemas, schema-change documents and validation PDFs are published alongside the ITR utilities.
- Selected statutory forms have offline JSON utilities; not every form can be filed offline.
- The published ERI API page still shows version 1.1, latest release 17-Nov-2021. Treat it as a design reference until the department confirms current API/sandbox details and new-Act support.

## 2. Official government tools and modules

### 2.1 ITR offline modules (AY 2026-27)

The portal's AY 2026-27 download catalogue was checked on 13-Nov-2026. The utility versions below are a point-in-time snapshot, not a promise that they remain current after that date.

| Form | Published utility version (latest release) | Published schema / validation snapshot | Who it is for (summary) |
|---|---|---|---|
| ITR-1 | Common offline 1.2.5 (16-Oct); Excel 1.2 (31-Jul) | Schema 15-May to 30-Jun; change doc 1.1; validation 15-May | Resident individual; prescribed salary/property/other-source cases and thresholds. |
| ITR-2 | Common offline 1.2.5 (16-Oct); Excel 1.5 (12-Nov) | Schema 26-May to 13-Aug; change doc 1.2; validation 26-May | Individuals/HUFs without PGBP. |
| ITR-3 | Common offline 1.2.5 (16-Oct); Excel 1.4 (15-Oct) | Schema 18-Jun to 30-Jun; change doc 1.1; validation 18-Jun | Individuals/HUFs with business or professional income. |
| ITR-4 | Common offline 1.2.5 (16-Oct); Excel 1.2 (01-Sep) | Schema 15-May to 30-Jun; change doc 1.1; validation 15-May | Eligible presumptive cases; eligibility must be tested, not inferred from turnover alone. |
| ITR-5 | Offline 1.0.4 (30-Oct); Excel 1.6 (29-Oct) | Schema 07-Jul to 05-Aug; change doc 1.1; validation 07-Jul | Firms, LLPs and other non-individual / non-HUF / non-company cases, subject to form exclusions. |
| ITR-6 | Offline 1.0.2 (04-Nov); Excel 1.2 (30-Oct) | Schema and validation released 04-Aug | Companies other than companies claiming exemption under section 11. |
| ITR-7 | Offline 1.0.1 (16-Oct); Excel 1.3 (15-Oct) | Schema and validation released 09-Jul | Specified trusts, institutions and other eligible persons. |

**Official catalogue**: [ITR downloads — AY 2026-27](https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns)

**Implementation rule**: Archive the utility, JSON schema, schema-change PDF and validation PDF together as a single release bundle, with version/date/checksum. Never mix a schema from one release with a validator from another without testing.

### 2.2 Statutory form offline utilities

The department's statutory-form offline manual lists support for selected forms. The list below is a roadmap inventory; actual availability must be checked under the relevant Act selector and filing period.

| Form family | Purpose | Observed department module status |
|---|---|---|
| 3CA-3CD / 3CB-3CD | Tax audit report and statement of particulars | Legacy utility v1.5; latest 02-Apr-2026; schema latest 01-Apr-2026; change doc v2.5. |
| 10B / 10BB | Specified trust / institution audit reports | AY 2023-24 onwards utilities v1.5; latest 01-Apr-2026; schemas updated 01-Apr-2026. |
| 15CA / 15CB | Legacy remittance information / accountant certificate | Listed among legacy offline forms; verify current utility/schema version. |
| 145 / 146 | New Act equivalents for remittance information / accountant certificate | Common utility v1.1; first release 15-Apr-2026; latest 30-Apr-2026. |
| 3CEB | Transfer-pricing accountant report | Utility v1.5 latest 01-Apr-2026; schema latest 23-Dec-2025. |
| 29B / 29C | Legacy MAT / AMT reports | Schema updates 01-Apr-2026; utility status should be rechecked. |
| 15G / 15H / 15CC / Form V | Other selected declarations / statements | Listed in the statutory forms offline utility supported list. |

**Key manuals**: [Statutory forms offline manual](https://www.incometax.gov.in/iec/foportal/help/offline-utility-statutory-forms) | [Statutory forms FAQ](https://www.incometax.gov.in/iec/foportal/help/offline-utility-statutory-forms-faq)

> **Do not assume every form is offline-enabled** — The department explicitly says some forms are online-only or offline-only. Maintain a per-form mode/Act/period registry and confirm filing mode before building a module.

### 2.3 The official e-filing API route

The public ERI page documents a Type-2 workflow covering login, taxpayer/client addition with consent, prefill, return validation and submission, e-verification and acknowledgement retrieval. This is the right long-term direction for a fully integrated product, but the currently published specification page lists v1.1 with a latest release date of 17-Nov-2021.

- Do not build production API calls solely from the 2021 PDFs. Obtain current sandbox URLs, credentials, authentication/certificate requirements, supported forms and years, new Act support, rate limits and error catalog in writing.
- Keep the application fully useful without API access: client-authorised portal downloads, manual AIS/26AS/Form 16 imports, local validations and JSON export.
- Use an integration adapter so that ERI API version changes do not touch the core tax engine.
- Do not use browser scraping or collect/stash client passwords and OTPs as a workaround for an unapproved API.

**Official ERI API page**: [API specifications](https://www.incometax.gov.in/iec/foportal/api-specifications)

## 3. The law library: two Acts, two Rulesets, one transition layer

The software must not be designed around a single "current Act" switch. Each return/proceeding must carry its relevant income period, filing period, governing Act, applicable Rules, amendment set and form/schema version.

| Authority pack | What to retain | TaxSuite treatment |
|---|---|---|
| Income-tax Act, 1961 (as amended by Finance Act 2026) | Consolidated legacy Act, amendments, Finance Acts, notifications and effective dates. | Legacy computation/return engine for AYs and pre-commencement matters. |
| Income-tax Rules, 1962 | Rules text plus amendment notification/circular history. | Legacy forms, procedures, thresholds, due dates and reporting rules. A fully consolidated current PDF was not confirmed in this research sweep. |
| Income-tax Act, 2025 (as amended by Finance Act 2026) | Official Act text and annual amendments. | Separate new-law engine for Tax Year 2026-27 onward, with a rule-driven section/form dictionary. |
| Income-tax Rules, 2026 | Notified Rules Gazette text and subsequent amendments. | New-law procedures, new forms, thresholds, reporting formats and due dates. |
| Finance Act 2026 | Enacted annual amendments and tax rates, including effective dates. | Separate annual rate/threshold package rather than embedding rates in code. |
| Section 536 transition guidance | CBDT 99-page transition FAQ, plus Act/Rules repeal and savings provisions. | A dedicated transition decision layer for tax payments, returns, TDS, reassessment, appeals, losses and NRIs. |
| CBDT circulars / notifications | Circular and notification feed, including Gazette numbers and effective dates. | Change-control pipeline with reviewer approval, rule release and regression tests. |

**New-law source hub**: [Income-tax Act 2025 / Rules 2026 hub](https://www.incometaxindia.gov.in/income-tax-act-202511) | [Act 2025 amended by Finance Act 2026](https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf)

**Legacy Act**: [Income-tax Act 1961 as amended by Finance Act 2026](https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_1961_as_amended_by_fa_act_2026-1-pdf)

**Rules / amendment streams**: [Rules 2026](https://www.incometaxindia.gov.in/income-tax-rule-2026) | [Rules 1962](https://www.incometaxindia.gov.in/income-tax-rules) | [Notifications](https://www.incometaxindia.gov.in/notifications) | [Circulars](https://www.incometaxindia.gov.in/circulars)

**Crosswalk and transition references**: [Act section comparison](https://www.incometaxindia.gov.in/utility-to-check-provisions-of-income-tax-act-1961-vis-a-vis-income-tax-act-2025) | [Rules comparison](https://www.incometaxindia.gov.in/utility-to-check-provisions-of-income-tax-rules-1962-vis-a-vis-income-tax-rules-2026) | [Forms comparison](https://www.incometaxindia.gov.in/utility-to-check-forms-under-income-tax-rule-1962-vis-a-vis-income-tax-rules-2026) | [CBDT transition FAQ](https://www.incometaxindia.gov.in/documents/d/guest/income-tax-document-faqs-on-interplay-and-transition)

> **Important legal-data principle** — A section number, tax rate, deduction ceiling, threshold, due date or form number must be keyed to the Act/Rule version and the relevant effective date. Store the source citation and reviewer approval with every rule.

## 4. Calculators and tax reference tools

Use the ITD calculators as independent benchmarks, not as the TaxSuite computation engine. The ITD calculator has Basic and Advanced modes, supports the 1961 and 2025 Acts, and compares old and new regimes. The Tax Information & Services hub advertises more than 40 tax-related analytical tools, including income tax, TDS and HRA tools.

**Official calculator**: [Income Tax Calculator user manual](https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/income-tax-calculator-um) | [Tax Information & Services tools](https://www.incometaxindia.gov.in/en/web/guest/tax-information-services)

| Build order | Calculator inventory |
|---|---|
| Core / MVP | Salary; house property; capital gains; business/profession; other sources; deductions/exemptions; tax regime comparison; tax slabs / special rates; rebate / surcharge / marginal relief / cess; tax credits; losses; interest and late fee. |
| Business return | Tax depreciation/block of assets; book-to-tax adjustments; presumptive income; partner remuneration/interest; advance-tax instalments; MAT/AMT where relevant. |
| Specialist / later | DTAA and foreign tax credit; ESOP/RSU; crypto/VDA; foreign assets; transfer pricing; trust/exempt income; tax audit reporting. |
| Reference tables | CII and indexation availability; rates and thresholds; surcharge; TDS/TCS rates; due dates; tax audit limits; deduction eligibility; form/section crosswalks. |

Every calculator must be Act-, tax-period-, assessee-category-, residence-, regime- and fact-pattern-aware. For each output, show inputs, formula trace, applicable provision, source version, assumptions and rounding. Keep special-rate income separate from normal slab income; never silently infer deduction eligibility from an uploaded proof.

## 5. Source data and integration inventory

| Source | Recommended integration |
|---|---|
| AIS / TIS | Import AIS JSON/CSV/PDF; preserve reported and processed/derived values; reconcile SFT, TDS/TCS, dividend, interest and other information. ITD confirms AIS downloads in PDF, JSON and CSV. |
| Form 26AS | Import authorised download or supported export; reconcile credits against AIS, Form 16/16A, challans and books. Do not assume a public API. |
| Prefill JSON | Import taxpayer-authorised portal JSON now; use ERI prefill API only after approved access and current API specs. |
| Form 16 / 16A | PDF extraction with source-page trace; multiple-employer consolidation; salary components and TDS matching. |
| Broker / mutual fund reports | Broker-specific CSV/XLSX/PDF adapters; transaction-level security data, dates, cost, STT, corporate actions, F&O and realised gain calculations. |
| Bank statements | CSV/XLSX/PDF import for interest, business cashflows, rent, loans and corroboration; do not equate every credit with taxable income. |
| TallyPrime | Use SVMD's existing local Tally Connector for TB, P&L, Balance Sheet, ledgers, vouchers, bank/cash and asset data. TaxSuite owns tax adjustments; connector owns extraction/normalisation. |
| GST and TDS data | Use existing GST engine and Protean TDS outputs as cross-checks for turnover, expenses, tax credits and challans—not as automatic income-tax classification. |
| Prior-year returns | Import ITR JSON, computation and acknowledgement; carry forward losses, depreciation, assets and taxpayer data with explicit reconfirmation. |

**AIS source**: [AIS help and download formats](https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/ais-annual-information-statement) | [Protean RPU / FVU and new TDS forms](https://tinpan.proteantech.in/downloads/e-tds/eTDS-download-regular.html)

## 6. Feature benchmark: popular tax platforms

The following is a summary of vendor-published product pages and is not an independent product review. Use it to understand market expectations, then verify each workflow in a demo/trial. Do not copy proprietary code, artwork, databases or protected implementation details.

| Product | Publicly advertised workflow features |
|---|---|
| [Winman CA-ERP](https://www.winmansoftware.com/products/ca-erp/) | Tally trial balance to Balance Sheet/ITR, single-window computation, ITR/3CD linked data, AIS/TIS/26AS, Form 16 PDF and broker Excel imports, prior-year import, error locator, alerts, MIS, backup and e-filing. |
| [Computax Professional](https://computax.in/product/income-tax-software) | Tax computation, set-off/carry-forward, online filing, DSC/EVC/e-verify, ITR-V, 26AS import, rectification, refund status, audit report workflow, outstanding-demand response, Form 10E/relief, error locator and prior-year roll-forward. |
| [Saral TaxOffice](https://www.saraltaxoffice.com/income-tax-software) | Assessee master, bulk ITR and status, ITR-V/refund/tax-payment status, ITD integration, tax meter, tax/interest/late fee computation, audit report and Excel/XML/26AS imports. |
| [KDK Spectrum Cloud](https://www.kdksoftware.com/itr-software/) | Bulk PAN onboarding, AIS/26AS auto-fetch, form selection, tax regime comparison, automated tax/interest, ITR 1–6, filing/notice tracking, acknowledgements, audit-form linking and cloud workflow. |
| [ClearTax TaxCloud / Tax Experts](https://cleartax.in/taxcloud) | Bulk client import, multiple team logins, Form 16/26AS and broker reports, recommended ITR, validation checks, pay/file, computation and acknowledgement sharing, e-TDS/Form 16 tools. |

### The baseline users will expect

- No duplicate entry: client data, Form 16, AIS/26AS, computation, ITR, audit report and prior-year values should flow from one trusted internal record.
- Bulk operations: client onboarding, document reminders, status checks, return filing and acknowledgements.
- Fast exception detection: error locator, missing data, AIS-vs-books mismatch, tax-credit mismatch, unusual changes and filing blockers.
- Practice management: maker/reviewer, task queues, deadlines, fees, MIS and client communication.
- Year-on-year continuity: roll-forward of client masters, losses, depreciation, capital gains opening balances and elections—always reconfirmed where facts can change.

## 7. Make filing elementary: recommended user experience

Do not expose the entire statutory form as the first screen. The interface should feel like a guided, intelligent checklist with an underlying professional-grade schedule model.

| Step | What the user sees |
|---|---|
| 1. Start a case | Select client and period. System identifies likely Act/tax year and proposes an ITR type with an explanation. |
| 2. Ask only relevant questions | Residence, taxpayer category, employer count, property, business, securities, foreign assets, deductions, prior losses and audit facts. Hide irrelevant sections. |
| 3. Request documents dynamically | Generate a tailored checklist from answers and prior-year data. Accept PDFs, Excel, CSV and official JSON. |
| 4. Extract and reconcile | Pre-populate; match AIS/TIS/26AS, Form 16, broker reports, bank interest and books. Present only gaps, conflicts and unclassified transactions. |
| 5. Ask targeted clarifications | Instead of a giant form, show one clear question per unresolved issue with evidence and why it matters. |
| 6. Compute and explain | Calculate both eligible regimes, tax, interest, refund/payable and show key drivers, assumptions and statutory references. |
| 7. Review and approve | Maker-checker queue, risk flags, evidence trail, override reasons and frozen approved snapshot. |
| 8. Generate and validate return | Build ITR schedules and JSON for the right schema version; run schema and business validations; provide plain-language correction steps. |
| 9. File and close | Initially export JSON for portal upload; record acknowledgement and verification. With approved ERI access, automate authorised steps. |
| 10. Continue after filing | Track e-verification, processing, refund, demand, defective returns and notices with due dates and reviewer assignment. |

> **The "elementary" principle** — The user should enter or confirm a fact once. TaxSuite should reuse it everywhere, explain why it needs additional information and show the user only what is incomplete or inconsistent.

### 7.1 Automation boundaries

| Automate aggressively | Keep human approval |
|---|---|
| Document classification; table extraction; AIS/26AS import; duplicate detection; source matching; draft client questions; form selection suggestions; computation; schema validation; status reminders. | Tax position; residency conclusions; deduction eligibility where facts are ambiguous; capital-gains classification edge cases; treaty treatment; tax audit conclusions; notice/appeal responses; final return approval and submission. |

AI is useful for reading and organising evidence, finding anomalies, mapping ledgers, explaining validation errors and drafting a client query. It must not be the authority for tax calculations or for deciding legal eligibility. Store the raw source, extracted value, confidence, reviewer correction and final accepted value.

## 8. Reference architecture

| Layer | Recommended design | Boundary |
|---|---|---|
| Frontend | React / Next.js + Zustand + React Hook Form + Zod | Guided wizard state and conditional schedules. Zustand manages shared workflow/UI state; React Hook Form manages complex forms; Zod provides immediate validation and shared TypeScript API contracts. Persist drafts to the backend; browser state is not the system of record. |
| Backend | Node.js / TypeScript modular monolith. | Domain services; clear modules; avoid microservices at the start. |
| Database | PostgreSQL for clients, tax periods, source records, computations, workflow and audit history. | Immutable snapshots for filed/approved versions. |
| Tax data model | Neutral internal representation of client, period, income, assets, deductions, losses, credits, elections and evidence. | Independent of any one ITR schema. |
| Rules registry | Effective-dated tables for slabs, thresholds, rates, deduction limits, interest, CII, due dates, eligibility and form maps. | Every rule has Act, source, effective_from/to, reviewer and version. |
| Tax calculation engine | Pure deterministic functions for income heads, set-off, tax, rebates, surcharge, cess, credits and interest. | Explainable trace; reproducible; tested. |
| Return adapters | Separate adapter for each ITR/form + Act + period + schema version. | Map internal data to published JSON schema. |
| Validation | Official ITR JSON Schema + server-side business validators; Zod for client/API input contracts. | Client validation is for UX only. Revalidate every request on the server; the matching official schema, schema-change documents and ITD validation artefacts remain authoritative for return payloads. |
| Integrations | Tally Connector, AIS/26AS imports, broker adapters, bank files, Protean RPU/FVU and ERI connector after approval. | Each source isolated behind adapter. |
| Security | MFA, least privilege, encryption, role-based access, audit trail, backup/restore and controlled document retention. | Security review before real client data. |
| Async processing | Redis + BullMQ queue with isolated worker process(es). | Queue OCR/PDF parsing, table extraction, large XLSX/CSV imports, AIS/26AS reconciliation, bulk report/JSON generation, scheduled reminders and approved API batch jobs. Keep workers separate from the web request process. |
| Job reliability | Idempotency, bounded retries, exponential backoff, timeouts and failed-job handling. | Expose queued/running/succeeded/failed states and progress. Support controlled manual replay with correlation IDs. Persist durable job metadata, actor, timestamps, source/output references and audit events in PostgreSQL; Redis is queue infrastructure, not the system of record. |
| Frontend state | Zustand + React Hook Form + Zod; optionally TanStack Query for server data fetching/mutations. | Use Zustand for shared wizard/workflow state, React Hook Form for screen-level forms, and Zod for client validation/shared TypeScript DTOs. Save drafts server-side and keep server state separate from temporary UI state. |

### 8.1 The calculation / return separation

1. Compute an item once in a neutral domain model (for example, a capital-gains transaction ledger).
2. Apply Act-specific and tax-period-specific rules to create the tax computation.
3. Map the computation into ITR-2, ITR-3, ITR-5 or another selected form through a versioned adapter.
4. Validate against the matching official JSON schema and published validation rules.
5. Keep the calculation, JSON output, source evidence and approval snapshot linked but independently versioned.

### 8.2 Background job processing

Document processing and large batch workloads must not run on the main Node.js request-response thread. The web application should accept the task, record it, enqueue it and return a job identifier; a separate worker process performs the work and reports progress and outcome.

- Use Redis + BullMQ as the initial TypeScript queue implementation, with worker processes separated from the web server. This is a practical starting point, not a permanent commitment to a particular queue vendor.
- Queue OCR, PDF parsing, table extraction, large XLSX/CSV imports, AIS/26AS reconciliation, bulk return generation, large report generation, scheduled reminders and approved API batch jobs. Small interactive validations and ordinary tax computations can remain synchronous where response time is predictable.
- Make jobs idempotent using a stable key based on task type, client/case, source document version and relevant parameters. Use bounded retries with exponential backoff, timeouts, resource limits, progress reporting, a failed/dead-letter state and controlled manual replay.
- Persist durable job metadata, actor, timestamps, correlation ID, source references and outcome in PostgreSQL. Redis coordinates queue execution; it must not be the only record of work performed.

### 8.3 Frontend state management and validation

The guided tax wizard will maintain state across many conditional sections. Use Zustand for shared workflow/UI state, React Hook Form for complex screen-level forms and Zod for immediate client-side validation and shared TypeScript API contracts. TanStack Query can manage server data fetching and mutation state where useful.

- Save drafts and progress to the backend so a browser refresh, device change or user handoff does not lose the case. Keep server state distinct from temporary UI state; browser memory is not the system of record.
- Client-side validation is for speed and usability only. The backend must revalidate every request and apply authoritative tax/business rules. Zod does not replace the department's ITR JSON Schema, schema-change documents or published validation rules.

## 9. Testing, governance and release controls

A tax computation error is a product defect, not a cosmetic issue. Build the test system before expanding form coverage.

- Create 200–500 anonymised historical golden cases with source documents, independently reviewed computation, prior-year continuity, filed JSON and acknowledgement.
- Cover salary, house property, business/profession, capital gains, foreign income, multiple employers, losses, trusts, firms/LLPs, companies, tax audit, special rates and transition scenarios.
- Run the same golden cases against every change to tax law, rules, schema, validation PDF, calculator or computation code.
- Compare against a trusted commercial product and the department utility, but use CA-reviewed expected results as the source of truth.
- No silent auto-correction: retain all inputs, changes, reviewer decisions and calculation traces.
- An approved return is immutable. Any change after approval reopens the review and requires a new sign-off.
- Test queue idempotency, duplicate uploads, retry/backoff, timeouts, worker restarts, partial failures, failed-job handling, manual replay and job progress/audit history.
- Test wizard branching, conditional required fields, client-side error messages, server-side rejection, draft recovery and simultaneous edits by maker/reviewer.

### 9.1 Rule update control

| Source stream | Cadence | Change-control action |
|---|---|---|
| ITD ITR utilities / schemas / validations | Weekly during filing season; monthly otherwise. | Archive package, checksum, schema diff, validation diff and adapter regression. |
| CBDT notifications / circulars | At least weekly; daily around major announcements. | Triage impact; tax reviewer approves rule changes; publish a dated rules release. |
| Finance Act / tax tables / CII | At enactment and every relevant notification. | Create year/Act-specific rules and re-run golden calculations. |
| ERI API and sandbox | Before integration sprint and after major portal changes. | Re-test authentication, consent, prefill, validate, submit, e-verify and acknowledgement. |
| Protean RPU / FVU | Before every quarter and new TY/FY release. | Update file layouts and test fixtures for each form and quarter. |

## 10. Build roadmap

| Window | Milestone | Deliverables |
|---|---|---|
| 0–4 weeks | Source library and product foundation | Collect current official artefacts, close ERI questions, model client/case/period, prototype guided UX, establish Zustand/React Hook Form/Zod form foundations, and stand up Redis/BullMQ worker infrastructure with job status, retries and audit records. |
| Months 2–4 | Core tax engine | Implement salary, house property, other sources, capital gains and business income foundations; old/new Act routing; tax and regime comparison; loss and credit ledgers. |
| Months 4–6 | ITR preparation and validation | Build ITR adapters for chosen forms; JSON schema validation; error locator; computation and review reports. |
| Months 6–9 | Internal pilot | Use a small anonymised / then controlled live pilot with manual portal upload; parallel review; audit trail, security, backups and operational checklist. |
| After stable pilot | Expand suite | ITR-5/6/7, statutory forms, tax audit, TDS, notices, direct Type-2 API integration after official approval and current specifications. |

**Time caveat**: This is a planning sequence for a small, competent engineering team with active CA product ownership. It is not a delivery guarantee. A mature multi-form commercial equivalent will be a multi-year product with continuous annual maintenance.

## 11. Risks and questions to close before coding the filing integration

- ERI: confirm Type-2 eligibility for SVMD, current documentation, sandbox/production URLs, current authentication, certificate, IP-whitelisting, consent and audit requirements.
- New Act return formats: monitor the official ITR downloads catalogue for the first Tax Year 2026-27 return schemas/utilities. The catalogue observed in this research sweep is an AY 2026-27 ITR set; do not assume those are new-Act TY schemas.
- Legacy law: maintain the 1961 Act / 1962 Rules and subsequent notifications for old AYs, reassessments, appeals, rectifications and saved proceedings.
- Statutory forms: the official offline utility covers selected forms only; decide whether unsupported forms are online-only, manual workflow or a later module.
- Background workload reliability: OCR, PDF parsing and large imports can starve request handlers or fail mid-process. Use isolated workers, idempotency, bounded retries, timeouts, durable job records and controlled replay.
- Baseline application security: define role access, encryption, audit logs, backups, recovery testing and staff-device controls before live taxpayer data enters the product.
- Commercial benchmarks: vendor feature pages are marketing material. Validate user experience through hands-on demos, not claims such as "one-click", "zero error" or "100% accurate".

> **Do not delay the core product for API access** — The client workspace, document ingestion, reconciliation, deterministic tax engine, schedule mapping and JSON generation can all be built and tested independently of the Type-2 ERI approval path.

**Scope and reliance note**: This is a product-planning research pack, not a legal opinion. Recheck the latest Act, Rules, Gazette notifications, CBDT instructions and official downloads whenever a rule or return is used. Statutory law and notified technical specifications prevail over this snapshot.
