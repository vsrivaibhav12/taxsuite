# AY 2026-27 ITR-1 official bundle discrepancy report

Status: **Stage 0A reconciliation — not CA-approved and not activation-ready.**
Checked: 2026-11-23, approximately 20:13–20:16 Asia/Kolkata
Official catalogue: `https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns`
Archived bundle: `knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1/` and `knowledge-base/06_Circulars_Notifications/Notification_No_45_2026_1962_Rules.pdf`

No archived source file was overwritten. Research downloads are under ignored `.dev/stage0a-research/` and are not release evidence.

## Current official bundle versus repository archive

| Artefact | Current official publication | Repository/archive state | 2026-11-23 byte/hash check | Discrepancy / risk |
| --- | --- | --- | --- | --- |
| Notified FORM ITR-1 / Rule 12 amendment | Notification No. 45/2026, G.S.R. 226(E), 30 March 2026; official URL `/2026-04/Notification%20No.45_2026.pdf` | Archived at `knowledge-base/06_Circulars_Notifications/Notification_No_45_2026_1962_Rules.pdf` | Research download: 920,052 bytes; SHA-256 `b7ca15d6ca15c16ac8ad8c62cce86bc4b50b9208bcc07370298bff8515911964`; exact match with archive | No byte discrepancy. Full form text still requires CA line-by-line review. |
| ITR-1 JSON schema | `ITR-1_2026_Main_V1.1.json`; portal lists first release 15 May 2026 and latest release 30 June 2026 | Archived and hash-pinned | Research download: 148,921 bytes; SHA-256 `6a0ef9f64065431879dcc724869d8455a640bcf11279d1818eb19f11448ce763`; exact match with archive | No byte discrepancy. **Unresolved identity/version risk:** archive is catalogued as V1.1, while embedded `SchemaVer`/`FormVer` patterns read `Ver1.0`. |
| ITR-1 validation rules | `CBDT_e-Filing_ITR%201_Validation%20Rules_AY%202026-27.pdf`; portal lists first and latest release 15 May 2026 | Archived and hash-pinned | Research download: 555,796 bytes; SHA-256 `fd0e447af6c0a6ed43c29697722c4d469f42d5e7a0bad54e21bd4600803a100a`; exact match with archive | No byte discrepancy. Independently versioned from schema; field-by-field reconciliation still pending. |
| Schema change document V1.1 | Portal link `/2026-07/ITR%201_Schema%20change%20document_AY2026-27_V1.1.pdf`; portal size shown as 221 KB | **Not archived in the knowledge base** (`LSR-ITR1-07`) | Research download: 226,726 bytes; SHA-256 `86fd1bcf287877b5a4c8ff091cc57ddcfd51d21fc41260eacec4ca070811b393` | Missing from immutable release bundle. Portal size is rounded; byte/hash identity is not yet archived or CA-confirmed. |
| ITR-1 Excel-based utility | Portal link `/2026-08/ITR1_AY_26-27_V1.2.zip`; portal lists first release 15 May 2026 and latest release 31 July 2026; size shown as 3.64 MB | **Not archived** | Research download: 3,818,404 bytes; SHA-256 `1bbcdc4e7c73d385591bfff812c5fcc9709d5856313df8c1b1547521f288588c` | Missing from immutable release bundle. Utility is evidence/tooling, not primary law; archive exact bytes before compatibility testing. |
| Common offline utility | Portal link `/2026-10/ITDe-Filing-2026-Setup-1.2.5.zip`; version 1.2.5; latest release 16 October 2026; first release 20 May 2026; portal size 45.7 MB. Separate macOS ZIP also published. | Metadata snapshot only; bytes not archived | Not downloaded in this increment | Compatibility with schema V1.1 and validation V1.0 is unconfirmed. Do not assume that common utility and ITR-1 Excel utility have identical schema support. |

## Release-pairing findings

1. **Four-artefact pairing remains unapproved:** notified form, schema V1.1, validation V1.0 and utility evidence are independently versioned.
2. **Validation predates the current schema file:** validation V1.0 is dated 15 May 2026; schema latest release is 30 June 2026. The pairing requires CA/department-artefact confirmation.
3. **Schema label conflict persists:** the pinned schema bytes remain identical, but the internal version text still says `Ver1.0` while the file/catalogue label says V1.1. This blocks activation until explained and approved.
4. **Standalone and common utilities must remain distinct records:** the ITR-1 Excel utility is V1.2 (31 July 2026) while the common utility is V1.2.5 (16 October 2026). Neither version number is a schema version.
5. **Portal-displayed sizes are not hashes:** use SHA-256 of immutable bytes for identity, not the portal’s rounded size.

## Required closure actions

| Gate | Required action |
| --- | --- |
| Archive | Move the exact schema-change PDF and ITR-1 Excel utility bytes into immutable knowledge-base storage with URL, retrieval timestamp, byte count and SHA-256. Decide separately whether the common utility ZIP is required for the approved pairing; if yes, archive it too. |
| Identity | A named person must open the archived PDFs/ZIPs and record title, version, release date and instrument identity. |
| Pairing | CA reviewer must approve the exact form + schema + validation + utility combination. |
| Schema conflict | Resolve the archived schema’s embedded `Ver1.0` text versus its V1.1 catalogue/file label through official evidence or CA-approved treatment. |
| Validation | Reconcile field-level ITR-1 validation rules against the schema and candidate adapter mapping. |
| Activation | Keep `activation_allowed: false` until every row above is closed. |

## Research-only hashes recorded on 2026-11-23

These hashes prove what this reconciliation downloaded; they do **not** make the files verified archives:

- Notification 45/2026: `b7ca15d6ca15c16ac8ad8c62cce86bc4b50b9208bcc07370298bff8515911964`
- ITR-1 schema: `6a0ef9f64065431879dcc724869d8455a640bcf11279d1818eb19f11448ce763`
- ITR-1 validation: `fd0e447af6c0a6ed43c29697722c4d469f42d5e7a0bad54e21bd4600803a100a`
- ITR-1 schema change V1.1: `86fd1bcf287877b5a4c8ff091cc57ddcfd51d21fc41260eacec4ca070811b393`
- ITR-1 Excel utility V1.2: `1bbcdc4e7c73d385591bfff812c5fcc9709d5856313df8c1b1547521f288588c`
