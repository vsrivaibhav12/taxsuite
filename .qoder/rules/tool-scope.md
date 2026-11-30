---
description: Boundaries for browser, database, publishing and document-writer tools in SVMD TaxSuite
trigger: always_on
---

# Tool scope (R11, R14, R15)

These boundaries apply to every tool and MCP server available in this workspace. They do not
replace R1–R15 in `AGENTS.md`; they state how the installed tools may be used under them.

- **Local browser automation is allowed** only for exercising the local UI (`pnpm dev`, `127.0.0.1`,
  `localhost`) with synthetic data — R14.
- **Local database work is allowed** against the embedded PostgreSQL harness (`pnpm db:dev:*`,
  `pnpm db:migrate`, `pnpm db:dev:bootstrap`, `pnpm verify`) — R14.
- **Explicit owner approval is required before mutating any non-local database**, including
  production, staging, shared or cloud instances, and before running any hosted migration, seed or
  schema-change command — R14.
- **Portal and ERI automation is forbidden.** Filing is manual official-JSON export plus user
  submission; never drive the income-tax portal, AIS/26AS, bank or ERI endpoints with a browser or
  request tool — R11, R14.
- **The TaxSuite browser extension is a product feature, not an assistant tool** (owner decision
  2026-11-30, `docs/DIRECTION_2026-11-30_BROWSER_EXTENSION.md`). It may be built and tested against
  synthetic files and a mock page. The rule above still applies to the assistant: it never drives
  the live portal itself.
- **Cloud publishing requires explicit owner approval**: deploying, publishing a site, uploading
  builds or client data to external services, or creating public URLs. Report the blocker instead
  of publishing — R14, R15.
- **Document writers** (DOCX/XLSX/PPTX tools) may write only to `knowledge-base/derived/`, `docs/`
  or a path the owner names. Never overwrite knowledge-base originals, migrations, rule releases,
  verified fixtures or approved snapshots — R15.
- **Never send client documents, PANs, return data or credentials to third-party, web or
  publishing tools** — R15.
- **Do not install, uninstall or reconfigure plugins, MCP servers or Skills** to work around these
  boundaries; ask the owner — R14.
