# SVMD TaxSuite — Engineering Starter Pack v2.0

**Prepared:** 14 November 2026  
**Product owner:** SVMD & Associates  
**Initial deployment:** Internal CA-firm use  
**Release strategy:** JSON-first, manual portal filing; ERI integration is a later authorised adapter.

## What is included

- `docs/TECHNICAL_SPECIFICATION.md` — implementation specification and product/architecture requirements.
- `docs/SVMD_TaxSuite_Technical_Specification_v2.docx` — formatted technical specification (v2).
- `docs/DECISION_LOG.md` — architecture decision records and deferred decisions.
- `docs/VALIDATION_REPORT_RESPONSE.md` — response to the independent engineering validation report.
- `database/001_initial_schema.sql` — PostgreSQL starter migration for core entities.
- `database/SCHEMA_NOTES.md` — design notes, including FX and document-deduplication decisions.
- `api/openapi.yaml` — OpenAPI 3.1 contract for MVP workflows, typed input resources and reconciliation.
- `packages/domain/src/types.ts` — shared TypeScript domain contracts.
- `packages/tax-engine/src/interfaces.ts` — deterministic tax engine and return adapter interfaces.
- `architecture/system.mmd` — Mermaid architecture diagram.
- `infra/docker-compose.yml` and `.env.example` — local PostgreSQL, Redis and MinIO development services.
- `backlog/backlog.csv` — current 71-ticket backlog (450 story points; maximum 8 points per ticket).
- `backlog/SVMD_TaxSuite_Engineering_Backlog_v2.xlsx` — formatted backlog tracker.
- `backlog/archive/` and `docs/archive/` — original v1 reference files.

## Start here

1. Review `docs/TECHNICAL_SPECIFICATION.md`, the formatted v2 DOCX and `docs/DECISION_LOG.md`.
2. Wave 0 is fixed on NestJS with the Express adapter. The proposed initial return scope is AY 2026-27 under the Income-tax Act, 1961: ITR-1 and ITR-2 first, followed by ITR-4 and ITR-3. Exact assessee eligibility and official utility/schema releases require CA sign-off.
3. Have a PostgreSQL engineer review and apply the migration in a disposable development database; run constraint, trigger, tenant-scope and re-upload tests before integrating the repository layer.
4. Validate `api/openapi.yaml` with the team's chosen OpenAPI 3.1 validator/code generator and generate typed clients only after contract review.
5. Create the pnpm/Turborepo monorepo using the proposed folder layout; keep the tax engine independent of HTTP, database, queue and UI packages.
6. Deliver tickets in priority/dependency order. Start Wave 0 by selecting 25–30 anonymised, CA-verified golden fixtures; do not put actual PANs or raw client documents in the engineering fixture repository.

## Development environment

Copy `infra/.env.example` to `infra/.env`, replace all sample passwords, and run:

```bash
cd infra
docker compose up -d
```

The Compose file is for local development only. Do not expose these ports to the public internet.

## Important engineering rules

- Amounts travel through the system as decimal strings and are calculated using a decimal arithmetic library. Never use JavaScript `number` for money or tax calculations.
- Income-item headline amounts are normalized to INR; foreign-currency source amount, currency, rate, rate date, source and legal conversion reference are retained as typed provenance. The applicable approved rule release determines the conversion method.
- A calculation run records its immutable input snapshot, approved rules release, engine version and output hash.
- A return package pins an approved schema release and adapter release. A schema update creates a new adapter/test release; it does not mutate an old filed return.
- The official ITD schema and validation artefacts are authoritative for the generated return payload. Initial adapters target AY 2026-27 under the 1961 Act (ITR-1 and ITR-2), subject to CA verification of eligibility and exact published schema releases. Zod validates UI/API inputs; it does not replace ITD validation.
- Redis/BullMQ coordinates background work. PostgreSQL stores durable job records and outcomes.
- AI/document extraction proposes facts; a human or deterministic reconciliation process must confirm facts before they become authoritative computation inputs.
- Do not store portal passwords, OTPs, DSC private keys or raw authentication secrets.
- No browser scraping or unauthorised portal automation.

## Verification status

- OpenAPI YAML parsed as OpenAPI 3.1.0; 35 paths and 56 schemas; all local `$ref` pointers resolve.
- SQL static checks confirm 34 tables, the partial active-document hash index, FX provenance fields, required `updated_at` columns/triggers and append-only audit trigger.
- Backlog integrity checks: 71 unique tickets, 450 story points, maximum 8 points per ticket, and all declared dependencies resolve.
- The technical specification was rendered to 15 pages and visually reviewed.
- **Not yet verified:** execution of the SQL migration against a live PostgreSQL instance; generated TypeScript compilation; OpenAPI code generation/runtime integration; CA approval of tax rules and official form releases.

## Readiness disclaimer

This is an engineering starter specification, not a tax opinion, an ERI approval, or a production-certified ITR engine. The current official schemas, utilities, rules, notifications, circulars, validation documents and API sandbox details must be downloaded, versioned and reviewed for each supported filing period before release.
