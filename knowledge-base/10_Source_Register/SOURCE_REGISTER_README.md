# Source register usage

`source_manifest.json` is the canonical machine-readable index. `source_register.csv` is a flat copy for review and import into RAG pipelines.

Fields:
- `id`: stable source identifier.
- `title`: human-readable title.
- `category`: document category.
- `authority`: legal/technical weight.
- `framework`: ACT_1961 / ACT_2025 / BOTH.
- `effective_scope`: period or workflow scope; not a substitute for provision-specific effective dates.
- `format`: pdf/json/html.
- `url`: canonical official URL.
- `download_path`: intended local path relative to KB root.
- `download`: whether the fetch script should attempt direct file retrieval.
- `notes`: known limitations and handling rules.

The manifest snapshot is 15 Nov 2026. Verify live official sources at the start of every release and filing season. If a URL redirects or the source is replaced, preserve old source and add a new source ID/version rather than silently changing the old record.

Fetch logs are dated per run: `download_log_2026-11-15.json` is the original full pass; `download_log.json` holds the latest manifest fetch (2026-11-21, primary legislation only). `retrieval_retry_2026-11-21.json` records the section C retry through authorised alternatives, including the aborted mirror attempt and the successful e-Gazette retrieval of the Finance Act 2025.
