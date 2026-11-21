# RAG ingestion guide for the coding AI

## Recommended ingestion strategy

Ingest the folder as a project knowledge base with source metadata preserved. Do not flatten the whole ZIP into one text file.

### Priority order

1. `11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md` — system/project instruction.
2. `13_Project_Baseline/engineering_starter_unpacked/**/docs/TECHNICAL_SPECIFICATION.md` and `DECISION_LOG.md` — technical authority.
3. `10_Source_Register/source_manifest.json` and `SOURCE_HIERARCHY.md` — legal source routing.
4. `01_Legislation/**`, `02_Rules/**`, `03_Finance_Acts/**` — primary legal documents after the fetch script retrieves them.
5. `04_Forms_and_Schemas/**`, `05_New_Act_Forms_2026/**`, `08_ERI_and_Technical_Specs/**` — filing/technical contracts.
6. `11_AI_Operating_Instructions/**` — implementation standards.
7. `13_Project_Baseline/**` — backlog, SQL, OpenAPI, Typescript contracts, architecture.
8. `12_Competitor_and_Workflow_Research/**` and `09_Calculators_and_Reference_Tables/**` — secondary aids.

## Chunking and metadata

- Chunk Acts by Part/Chapter/section, preserving headings and section/subsection numbering.
- Chunk Rules by Part/Chapter/Rule and preserve provisos, explanations, schedules and appendices.
- Chunk notifications by instrument and amendment clause; preserve Gazette number, publication date and effective date.
- Chunk circulars/instructions by circular number and paragraph.
- Chunk ITR schema JSON by top-level schedule/object and retain JSON Pointer path.
- Chunk validation PDFs by validation ID, field path, condition and error message.
- Chunk forms by form part/schedule/field group.
- Chunk technical docs by endpoint/component/schema.

Every chunk must retain metadata:
`source_id`, `title`, `publisher`, `authority`, `framework`, `period_start`, `period_end`, `publication_date`, `effective_from`, `effective_to`, `version`, `url`, `local_path`, `sha256`, `section_or_path`, `retrieved_at`, `status`.

## Retrieval query pattern

Before coding, ask retrieval for:
1. the provision in the relevant Act;
2. all Rules and amendment notifications for that provision;
3. Finance Act amendment/commencement;
4. relevant circulars/orders and binding judgments;
5. corresponding form/instructions/schema/validation;
6. prior engineering rule implementation and test fixture.

The model must return source IDs and precise section/rule/paragraph/schema path. If retrieval returns only an FAQ or a summary, continue retrieving primary sources.

## Conflict detection

Never merge contradictory chunks. Return both, compare dates and authority, then escalate if the legal effect is unresolved. A new source supersedes an old source only where the instrument says so and the effective date applies.

## Embeddings and search

Use hybrid full-text + vector search. Exact legal references, form numbers, section numbers, notification numbers, schema property names and validation IDs must be retrievable with keyword/BM25 search, not vector-only similarity.
