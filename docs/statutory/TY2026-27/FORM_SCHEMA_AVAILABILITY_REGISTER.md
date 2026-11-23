# TY 2026-27 return form and schema availability register

Status: **Track B publication check — no filing compatibility claim.**
Checked: 2026-11-23, approximately 20:12–20:21 Asia/Kolkata
Framework: Income-tax Act 2025 / Income-tax Rules 2026, Tax Year 2026-27 (income FY 2026-27).

## Official status found

The public e-filing return download catalogue checked at
`https://www.incometax.gov.in/iec/foportal/downloads/income-tax-returns`
exposed **AY 2026-27** return materials. No TY 2026-27 ITR form, JSON schema, validation rules, schema-change document or utility bundle was located in that public catalogue on this date.

The official CBDT transition FAQ, section “Filing of ITR for Tax Year 2026-27”, Q3.12, states:

> The new ITR forms under the Income-tax Rules, 2026 will be notified by the Government well before the due dates for filing returns for Tax Year 2026-27. These ITR forms will be made available on the e-filing portal.

Official FAQ URL: `https://www.incometaxindia.gov.in/documents/81799/11848482/FAQs-on-Interplay-and-Transition.pdf`
HTML research URL also located: `https://www.incometaxindia.gov.in/documents/d/guest/income-tax-document-faqs-on-interplay-and-transition`

The FAQ is a research aid and carries a general-guidance disclaimer; it is not a schema release and does not make a form available for engineering activation.

## Availability matrix

| Track B artefact | Official state on 2026-11-23 | Repository state | Engineering consequence |
| --- | --- | --- | --- |
| Notified TY 2026-27 ITR form(s) | `NOT_PUBLISHED_LOCATED` in checked public catalogue | None held | Do not create a production return adapter or claim form eligibility. |
| TY 2026-27 machine-readable JSON schema | `NOT_PUBLISHED_LOCATED` | None held | No production serialization, schema validation or export path. |
| TY 2026-27 validation rules | `NOT_PUBLISHED_LOCATED` | None held | No department business-validation implementation. |
| TY 2026-27 schema-change note | `NOT_PUBLISHED_LOCATED` | None held | No field-level change mapping. |
| TY 2026-27 standalone/common utility | `NOT_PUBLISHED_LOCATED` | None held | No utility compatibility or round-trip evidence. |
| Income-tax Act 2025 as amended by Finance Act 2026 | Official URL known; bytes not archived | `OFFICIAL_URL_ONLY` | Legal mapping may proceed only as research; no release citation. |
| Income-tax Rules 2026, G.S.R. 198(E) | Official URL known; bytes and amendment chain not archived | `OFFICIAL_URL_ONLY` | Domain modelling may proceed; every rule requires archived text and CA review. |
| Finance Act 2026 s.3 / First Schedule Part I-B | Research-retrieved from official e-Gazette, not archived | `RESEARCH_RETRIEVED_NOT_ARCHIVED` | Candidate Track B rate evidence only. |
| Section 536 repeal/savings | Official Act URL known; bytes not archived | `OFFICIAL_URL_ONLY` | CA transition analysis required for every cross-period case. |
| New statutory forms research (145/146/26 etc.) | Research notes only; notified forms/schemas not collected | `NOT_COLLECTED` | Crosswalk is non-executable; no automation. |

## Permitted and prohibited work while publication remains missing

Permitted:

- Track B legal mapping from archived/research sources to a provisional source matrix.
- Domain modelling that keeps `ACT_2025`/`TAX_YEAR` separate from `ACT_1961`/`FINANCIAL_YEAR`.
- Synthetic fixtures that are explicitly non-statutory and never used to approve a release.
- Source-monitoring automation that records official URL, publication date and retrieval metadata.

Prohibited:

- Production Track B return adapter.
- Claimed filing compatibility or generated official JSON.
- Reuse of an AY 2026-27 schema, validation file or adapter mapping as a TY substitute.
- CA golden-case approval based on synthetic outputs.
- ERI/portal automation.

## Recheck rule

Re-check the official e-filing return catalogue and CBDT notifications before every Track B work session and at least weekly while the filing season approaches. When a TY bundle appears, archive exact bytes immutably and record:

1. Form/notified instrument number, date and URL.
2. JSON schema filename, dialect, release date, byte count and SHA-256.
3. Validation document version, date, byte count and SHA-256.
4. Schema-change document version, date, byte count and SHA-256.
5. Utility/version evidence and compatibility scope.
6. Named-person identity check and CA approval of the exact combination.

Until those fields exist, Track B remains **legal-research and synthetic-test preparation only**.
