# Tax preparation workflow and safe automation design

## Target experience

The user should work through a guided, exception-driven workflow, not manually fill every statutory schedule from scratch.

1. Open client and tax case; system derives period/framework candidate, user confirms.
2. Request/upload documents via a client checklist.
3. Classify documents in background workers; store source page coordinates and extraction evidence.
4. Extract proposed tax facts (salary, TDS, AIS/TIS, 26AS, bank interest, broker trades, property transactions, books, deductions).
5. Reconcile sources: Form 16 vs AIS/TIS/26AS, books vs Tally extracts, broker statement vs capital-gains ledger, bank interest vs AIS, TDS credits vs books and portal data.
6. Show exception list: duplicates, missing source, amount mismatch, date mismatch, classification uncertainty, tax credit discrepancy, unsupported claim.
7. Ask only targeted questions tied to a particular exception. Never silently invent missing values.
8. Compute using the selected legal rule release; show tax computation and explanation/trace.
9. Generate ITR schedules and return JSON through the selected adapter.
10. Run local validations, official schema validation and available cross-schedule rules.
11. Maker prepares; checker reviews facts, exceptions, calculation, JSON and supporting documents.
12. Approval binds to immutable payload hash. Any change invalidates approval.
13. Export JSON and filing pack. User submits on portal, records acknowledgement / e-verification / refund / processing status manually until authorised API integration is enabled.

## Background jobs (BullMQ)

Separate asynchronous jobs from HTTP request lifecycle:
- malware/file type/size validation and object storage finalize;
- PDF page split, OCR, text extraction, table extraction;
- Excel/CSV normalization and import;
- AIS/TIS/26AS or Form 16 parser jobs;
- Tally connector fetch/import and normalization;
- broker statement import and contract-note aggregation;
- reconciliation runs;
- return package validation and PDF rendering.

Job requirements: idempotency key, correlation ID, firm/case ownership, status/progress, bounded retries, exponential backoff, dead-letter handling, operator replay, safe cancellation, worker version, input hash, result hash and immutable audit events.

## Automation boundaries

| Task | Automation | Human control |
|---|---|---|
| Document classification | Suggested automatically | User can correct |
| OCR/table extraction | Automated background job | User confirms key facts |
| Ledger/AIS/26AS matching | Automated candidate matching | Reviewer resolves mismatches |
| Income classification | Suggested | CA/preparer confirms ambiguous classification |
| Tax computation | Deterministic engine | CA reviews exceptions and legal positions |
| ITR field mapping | Versioned adapter | Regression tests and reviewer approval |
| Validation | Automated | Blocking errors must be resolved |
| JSON generation | Automated | Reviewer approves exact hash |
| Portal submission/e-verification | Not automated in MVP | Explicit user action / authorised API only |

## UX principles

- Ask the taxpayer only what the system cannot infer from reliable evidence.
- Every question should explain why it is needed and cite the source document/schedule.
- Show imported values and their sources side-by-side.
- Make manual edits visible and traceable.
- Provide one consolidated exceptions queue and a completion meter, not hundreds of irrelevant fields.
- Provide “why is this asked?” and “where did this number come from?” explanations.
- Preserve a full form view for expert reviewers even if taxpayer/preparer workflow is simplified.
