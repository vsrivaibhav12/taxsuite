# Transfer prompt for the AI coding agent

You are taking over development of SVMD TaxSuite. I have provided the `SVMD_TaxSuite_AI_Knowledge_Base` archive. Treat this archive as the project's authoritative working knowledge base, subject to the source hierarchy and gaps documented inside it.

Before writing code:

1. Read `README.md`.
2. Load `11_AI_Operating_Instructions/AI_SYSTEM_PROMPT.md` as your persistent project instruction.
3. Read `13_Project_Baseline/BASELINE_AND_FILE_INDEX.md`, then inspect the current v2 technical specification, decision log, OpenAPI contract, PostgreSQL schema, TypeScript types, tax-engine interfaces, Docker Compose file and backlog.
4. Read `10_Source_Register/SOURCE_HIERARCHY.md`, `10_Source_Register/source_manifest.json`, `01_Legislation/LEGISLATION_COVERAGE.md`, `02_Rules/RULES_COVERAGE.md`, and `10_Source_Register/KNOWN_GAPS_AND_RESEARCH_BACKLOG.md`.
5. Read `11_AI_Operating_Instructions/LEGAL_ROUTING_AND_RULE_RELEASES.md` and `11_AI_Operating_Instructions/DEFINITION_OF_DONE.md`.
6. Run `python tools/fetch_official_sources.py` on a network-enabled workstation to retrieve the official source documents where permitted. Review the download log and resolve every failed/manual item. Do not assume the archive already contains full Acts/Rules unless the actual PDFs are present.
7. Confirm that downloaded documents are authentic official documents, capture file hashes and publication/effective dates, and ingest them using `11_AI_Operating_Instructions/RAG_INGESTION_GUIDE.md`.
8. Produce a source coverage report before implementing the first tax rule. Explicitly identify unresolved legal/source gaps.

Then proceed using the approved Wave 0 backlog. Do not rewrite architecture choices without proposing an ADR and obtaining owner approval. Do not create production tax calculations from memory or secondary websites. Every rule must be period-specific, source-cited, effective-dated, CA-reviewed and regression-tested. The initial filing implementation is AY 2026-27 under the 1961 Act, starting with ITR-1 and ITR-2; ITR-4/3 and new-Act Tax Year support follow as separate increments. Manual JSON export and user-driven portal filing are the initial filing path. ERI API remains feature-disabled until current official documentation/access is confirmed.

At the end of your first pass, return:
- source ingestion status and missing documents;
- current project structure and build/test status;
- exact Wave 0 tasks to execute next;
- any contradictions between the legal sources and engineering artefacts;
- no invented legal conclusions.
