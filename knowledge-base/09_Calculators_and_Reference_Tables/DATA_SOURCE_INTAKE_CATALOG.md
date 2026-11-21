# Taxpayer source-data intake catalogue

## AIS / TIS

- AIS is the Income Tax Department's broad information statement intended to provide a view of taxpayer information and support pre-filling.
- TIS contains information-category aggregated information, including reported/processed/derived values.
- The official FAQ says AIS can be downloaded in PDF, JSON and CSV. Prefer JSON/CSV for deterministic import where available; PDF remains useful for human review.
- From AY 2023-24, the official FAQ says Form 26AS on TRACES displays TDS/TCS-related data, with other transaction information reflected in AIS. Preserve both sources; do not double-count the same item.
- AIS data can be subject to feedback/correction and reported vs processed vs derived values differ. Store all values and status separately; never overwrite original reported amount with derived value.

## Form 26AS / TDS/TCS credits

- Obtain client-provided statement or permitted portal-derived export.
- Normalize deductor/collector TAN, section, quarter, amount paid/credited, tax deducted/collected, deposit status, transaction/date and challan references where present.
- Match tax credits against salary certificates, Form 16/16A, books, AIS and return schedules. Differences need a resolution workflow.
- Do not infer that a TDS credit is claimable solely because a row was imported. Validate statutory entitlement and data status.

## Form 16 / Form 16A

- Treat PDF as evidence and extraction source; capture employer/deductor identity, salary/receipt detail, exemptions, deductions, taxable salary, TDS, certificate period and part-level fields.
- Reconcile to payroll data, AIS and Form 26AS. Retain page-level source evidence.
- Do not hardcode a single Form 16 layout; parsers must be version-aware and support manual correction.

## Bank / interest documents

- Accept bank interest certificates, statements and AIS rows.
- Normalize account/product, bank/branch, accrual period, gross interest, TDS and currency.
- Deduplicate by source identity and period; keep source rows before aggregation.

## Broker / capital gains reports

- Parse broker tax P&L, capital gain statements, contract notes and demat statements as separate evidence types.
- Preserve ISIN/security identifier, quantity, buy/sell dates, gross value, fees/charges, corporate actions, acquisition history and transaction source.
- FIFO and holding-period calculations require rule and market data source validation; do not treat broker tax report as the legal source of cost or tax rate.

## Tally and accounting data

- Use SVMD's Tally Connector as an accounting extraction interface, not as the tax rules engine.
- Import trial balance, ledgers, voucher details, P&L, balance sheet, fixed asset register and supporting vouchers with snapshot timestamp and Tally company/period context.
- Keep raw snapshot and normalized data; map ledgers to tax schedules with a human-reviewable mapping table.

## Client questionnaires / manual input

- Ask only facts not established by reliable documents: residential status, ownership/share, purpose/use of property, cost/date of acquisition, eligibility/intent elections, foreign assets, related-party transactions and confirmations.
- Record who confirmed the fact, date, source/evidence, and whether it is preparer-entered or taxpayer-confirmed.

## Import design

Each source adapter must be idempotent, versioned and reversible. Preserve original file and row identity, parser version, checksum, row-level confidence and source pointer. Re-import must not duplicate the transaction; corrections should supersede with a full audit trail.
