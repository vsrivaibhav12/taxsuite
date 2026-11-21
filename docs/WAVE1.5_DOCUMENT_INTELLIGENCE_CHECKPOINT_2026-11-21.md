# Wave 1.5 checkpoint — real document intelligence (21 November 2026)

This checkpoint records what is implemented and what was actually executed for the Wave 1.5
"real document intelligence" milestone. Claims below are limited to commands run in this
environment. No tax provision, expected golden result, legal conclusion or client document was
added.

## Environment

- Embedded PostgreSQL 16.15 on `127.0.0.1:55432`, API tests connected as the non-superuser
  `taxsuite_app` role.
- Node 24.22.1, pnpm 12.21.0, Vitest 5.1.0, NestJS 12, Next.js 16.4.6.
- Docker, Redis, MinIO and a live Keycloak realm were unavailable.

## Migration evidence

`DATABASE_URL=postgresql://taxsuite:***@127.0.0.1:55432/taxsuite pnpm db:migrate`

- `005_document_intelligence` applied; `5 applied, 5 discovered`.
- Verified in `information_schema`/`pg_indexes`:
  - `source_documents.scan_status`, `scan_engine`, `scan_completed_at`, `scan_details_json`
  - `background_jobs.heartbeat_at`, `timeout_ms`, `lease_expires_at`, `replay_count`,
    `parent_job_id`, `content_sha256`
  - `idx_documents_scan_status`, `idx_jobs_active_content_sha`
  - `extracted_fact_history` (tenant RLS + append-only trigger)
- The schema now has 38 application tables; 31 have forced row-level security.

## Ticket-level acceptance results

| Ticket | Requirement | Result | Evidence |
| --- | --- | --- | --- |
| DOC-001 | Reconcile download criterion | Met | Authenticated streaming download returns exact bytes with `ETag`, `X-Content-SHA256`, `X-Content-Verification`; cross-firm GET is 404. Signed URLs were not added. |
| DOC-002 | Scanner abstraction; quarantine; fail closed | Met | `ContentScanner` port; `SignatureContentScanner`; `UnconfiguredContentScanner` always returns FAILED. EICAR upload returns 422, document `QUARANTINED`/`INFECTED`, bytes deleted, download/rescan return 409. |
| DOC-002 | Duplicate-processing protection | Met | Partial unique index `(firm_id, tax_case_id, content_sha256)` where status is QUEUED/RUNNING and idempotent enqueue lookup. |
| DOC-003 | `PARTIAL` extraction status | Met | Real PDF with the employer TAN omitted completes with job result `status: PARTIAL`, run `PARTIAL`, warnings, and no `EMPLOYER_TAN` fact. |
| JOB-001 | Timeout/heartbeat/lease | Met (inline) | `startExtraction` sets heartbeat and lease from `timeout_ms`; extraction races the executor against the timeout and maps expiry to retryable `JOB_TIMEOUT`. |
| JOB-001 | Controlled replay/idempotency | Met (inline) | First failure requeues; exhausted retries reach `DEAD_LETTER`; replay creates a child job (`parentJobId`, `replayCount: 1`), rejects a succeeded job with 409, and repeated `Idempotency-Key` returns the same child; the original row is unchanged. |
| REC-001/REC-003 | Resolution with reason, concurrency, audit | Met | `PATCH .../items/{itemId}` with `If-Match` returns 200/ETag `"2"`, 412 on stale, writes a `RECONCILIATION_ITEM` UPDATE revision, and is 404 cross-firm. |
| TAX-002 | Completeness blockers | Met | Empty case returns `INCOMPLETE` with six blocker codes and a 64-hex override token; snapshot POST is 422 with `REQUIRED` hint; wrong token is 422 `STALE_TOKEN`; correct token + reason creates an `INCOMPLETE` snapshot marked `override.used`. |
| IMP-002 | Form 16 PDF extraction | Partial | One text layout parses Part A/Part B fields with page, locator and confidence; missing sections are reported, never inferred. OCR fallback and CA layout approval remain. |
| DOC-004 | Reviewer interface | Backend met; UI unverified in browser | Page `/review/[documentId]` shows PDF page, fields, confidence, locator, decisions, reason and history. Typecheck and production build pass; no authenticated session was available to run it. |

## Runtime test evidence

`DATABASE_APP_URL=postgresql://taxsuite_app:***@127.0.0.1:55432/taxsuite pnpm --filter @taxsuite/api test`

```
Test Files  5 passed (5)
Tests       41 passed (41)
```

Key tests in `apps/api/test/documents-workflow.integration.test.ts`:

- stores raw bytes, records `scanStatus: CLEAN` and engine `signature-scanner`
- quarantines EICAR content and withholds the bytes
- parses a real text PDF, reports `PARTIAL`, omits the missing field, preserves page 2/locator
- replays only dead-lettered jobs and leaves the original immutable
- confirms, corrects and rejects proposals; re-review appends history (`PENDING → ACCEPTED →
  CORRECTED`)
- resolves reconciliation items with 412 on stale version and revision history
- blocks an incomplete snapshot, rejects a stale token and accepts a reasoned override
- cross-firm access to document, scan, replay, history and resolution is 404

Other suites:

- `pnpm --filter @taxsuite/security test`: 41 tests, including 5 content-scanner tests
- `pnpm --filter @taxsuite/document-ingestion test`: 13 tests, including 5 PDF parser tests
- `pnpm --filter @taxsuite/api typecheck`, `@taxsuite/api-client typecheck/build`,
  `@taxsuite/web typecheck` and `pnpm --filter @taxsuite/web build`: pass
- `api-client` regenerated from `api/openapi.yaml`; contract publishes 75 operations
- Full workspace with `DATABASE_APP_URL` set: `pnpm test` → 10 packages, 183 passed,
  1 skipped (the Windows-only symlink case); `pnpm build` 15/15 tasks; `pnpm typecheck`
  24/24 tasks; `pnpm lint`, `pnpm format:check`, `pnpm validate:rules`,
  `pnpm validate:fixtures` and `pnpm validate:openapi` pass. The database schema test now
  expects migration `005`.

## UI

- `apps/web/src/app/review/[documentId]/page.tsx` and `review-workspace.tsx` implement the
  side-by-side reviewer screen: embedded original PDF page selector, proposal list with
  confidence/page/locator, ACCEPT/CORRECT/REJECT with reason, and append-only history fetched
  from `GET /documents/{id}/extracted-facts/{factId}/history`.
- `next.config.ts` proxies `/api/*` to `API_BASE_URL` so the OIDC session cookie remains
  first-party.
- The page compiles in a production build. It was **not** loaded in a browser because no live
  Keycloak session exists; no browser validation is claimed.

## Files created/modified

Created: `database/005_document_intelligence.sql`,
`packages/security/src/content-scanner.ts` (+ spec),
`packages/document-ingestion/src/form16-pdf.ts` (+ spec),
`apps/web/src/app/review/[documentId]/page.tsx`,
`apps/web/src/app/review/[documentId]/review-workspace.tsx`,
`docs/WAVE1.5_DOCUMENT_INTELLIGENCE_CHECKPOINT_2026-11-21.md`.

Modified: `packages/application/src/documents.ts`, `extraction.ts`, `tax-inputs.ts`,
`document-workflow.ts`; `packages/database/src/pg-workflow-repository.ts`,
`pg-tax-input-repository.ts`; `packages/document-ingestion/src/executor.ts`, `index.ts`,
`package.json`; `packages/security/src/index.ts`; `apps/api/src/runtime.ts`,
`persistence/persistence.module.ts`, `documents/documents.controller.ts`,
`tax-inputs/tax-facts.controller.ts`; `apps/api/test/documents-workflow.integration.test.ts`,
`contract.spec.ts`, `packages/database/test/schema.integration.test.ts`; `api/openapi.yaml`;
generated `packages/api-client/src/schema.d.ts`; `apps/web/next.config.ts`, `globals.css`;
`infra/.env.example`; `docs/backlog.csv`; `docs/BACKLOG_RECONCILIATION.md`;
`docs/RBAC.md`; `README.md`.

## Limitations and blockers

- **Redis/BullMQ, MinIO/S3, Keycloak and backups were not run.** Their adapters remain
  unit-tested only; no live deployment was claimed. P3 infrastructure integration is
  environment-blocked.
- **No OCR.** Scanned/image Form 16 pages are out of scope until a separate OCR fallback is
  built and reviewed.
- **One Form 16 layout.** It is a defined synthetic/dev layout; real employer layouts require
  CA selection and regression fixtures before production reliance.
- **UI not browser-tested** because authentication cannot be completed without a realm and
  MFA configuration.
- **No tax provisions or golden cases.** ITR-1 adapters and computation remain gated on legal
  sources and CA approvals.

## Recommended next tasks

1. Supply Redis, MinIO and a non-production Keycloak realm; run BullMQ retries/timeout/replay,
   the S3 adapter and an OIDC MFA login end to end.
2. Exercise the review UI in a browser against a seeded synthetic PDF once authentication is
   available; add screenshots/step evidence.
3. Get CA review of the Form 16 layout and add a second authorised layout plus an OCR fallback
   as a separate adapter.
4. Add the missing-information/clarification queue and wire completeness blockers into it.
5. Run the full workspace gates (`build`, `typecheck`, `test`, `lint`, `format:check`,
   `validate:rules`, `validate:fixtures`) in CI.
