# Finance Act 2026 applicability register

Status: **Stage 0A research register — CA approval pending. Not a rule release.**
Prepared: 2026-11-23
Related machine-readable register: `docs/statutory/FA2026_APPLICABILITY_REGISTER.csv` (all 161 Finance Act 2026 clauses).

## Source and retrieval state

| Field | Value |
| --- | --- |
| Instrument | Finance Act, 2026 (No. 4 of 2026), assented and published 30 March 2026 |
| Gazette identifier | `CG-DL-E-31032026-271439` |
| Official e-Gazette URL | `https://egazette.gov.in/WriteReadData/2026/271439.pdf` |
| CBDT URL | `https://www.incometaxindia.gov.in/documents/d/guest/finance-act-2026-pdf-1` |
| Research retrieval | 2026-11-23, 20:19 Asia/Kolkata, from the official e-Gazette URL |
| Research SHA-256 | `f01136356e61b2534328153941a68f13afd06fe8587d347757c89101d9cc564f` |
| Research copy | `.dev/stage0a-research/finance-act-2026-egazette.pdf` (ignored development research copy, **not** an immutable knowledge-base archive) |
| CBDT automated retrieval | HTTP 403 on 2026-11-23; no access control was bypassed |
| Archive status | `RESEARCH_RETRIEVED_NOT_ARCHIVED`; move to `VERIFIED_ARCHIVED` only through the source-acquisition record, immutable storage, identity confirmation and CA confirmation |

## Reconciliation decision

Finance Act 2026 must **not** be categorically excluded from AY 2026-27.

The Act expressly contains two annual rate chapters:

- **section 2 and First Schedule Part I-A:** AY 2026-27 under the Income-tax Act, 1961;
- **section 3 and First Schedule Part I-B:** Tax Year 2026-27 under the Income-tax Act, 2025.

It also amends the 1961 Act in clauses 4–34 and the 2025 Act in clauses 35–129. Every clause has its own target, commencement basis and release decision in the CSV. A blanket statement that “Finance Act 2026 is not an AY 2026-27 source” is therefore incorrect. A blanket statement that “all Finance Act 2026 amendments apply to FY 2025-26” would also be incorrect.

## Track A — AY 2026-27 / Income-tax Act 1961

| Finance Act 2026 clause | Applicability decision | Engineering treatment |
| --- | --- | --- |
| s.2 + First Schedule Part I-A | **AY 2026-27 annual rates, surcharge and cess source.** CA must verify the exact rate-table application to the ITR-1 population before release. | Candidate source for the future statutory AY release; no parameter may be activated until archived, hash-locked and CA-approved. |
| Clauses 4–34 | Procedural, transitional, penalty, appeal, filing and proceeding clarifications with clause-specific retrospective or prospective dates. | Not FY 2025-26 income-computation parameters by default. Each clause remains individually reviewable for workflow effects such as due dates, revised-return fees, demand interest and updated returns. |
| Clause 161 | Amends Finance Act 2025 s.20 and is deemed effective from 1 April 2025. | CA review required before any use; no automatic release impact. |

## Track B — TY 2026-27 / Income-tax Act 2025

| Finance Act 2026 clause(s) | Applicability decision | Engineering treatment |
| --- | --- | --- |
| s.3 + First Schedule Part I-B | **TY 2026-27 annual rates, surcharge and cess source.** CA must verify exact rate-table application. | Candidate source for the future statutory TY release; separately gated from Track A. |
| Clauses 35–129 | Amendments to the Income-tax Act 2025, generally commencing 1 April 2026 under Finance Act 2026 s.1(2)(a), subject to any clause-specific date. | Track B legal mapping may use the register for research, but no statutory parameter or adapter may be released until the Act/Rules bytes are archived and CA-approved. |
| Clause 84 | Contains a TDS amendment with one element expressly tied to 1 April 2027. | Apply the clause-specific date; do not flatten to one effective date. |
| Clause 87 | One substitution is expressly effective from 1 October 2026. | Apply the clause-specific date. |
| Clause 107 | Inserts penalty-procedure text that speaks to assessment events on or after 1 April 2027. | Keep the event-date distinction. |
| Clause 122 | Amends s.536 repeal/savings transition. | CA transition decision required for cross-period cases. |
| Clauses 130–144 | Foreign Assets of Small Taxpayers Disclosure Scheme, 2026; commencement depends on s.130(2) notification. | No return-computation, ITR-1 or filing-adapter dependency. |

## Explicit non-inferences

1. Finance Act 2026 **is** relevant to AY 2026-27 because s.2/Part I-A contains the annual rates under the 1961 Act.
2. Finance Act 2026 amendments to the 2025 Act are **not** Track A law.
3. Clause-specific dates override any annual generalisation.
4. Section 1(2)(a) covers Finance Act 2026 sections 2–129, s.152(b) and s.156 from 1 April 2026; sections 153–155 await notified commencement.
5. The current knowledge-base archive still lacks immutable Finance Act 2026 bytes. This register changes the applicability mapping, not the release status.
6. No tax parameter, fixture, computation or adapter is approved by this register.

## CA approval queue

| Item | Required CA decision |
| --- | --- |
| FA2026 s.2 / First Schedule Part I-A | Confirm that it supplies the controlling AY 2026-27 annual rates and reconcile it with Finance Act 2025 amendments and any department utility/schema behaviour. |
| FA2026 clauses 4–34 | Confirm each clause’s AY 2026-27 procedural applicability and identify any clause that affects the initial ITR-1 workflow. |
| FA2026 clauses 35–129 | Confirm Track B applicability, clause-specific commencement and transition treatment. |
| FA2026 clauses 130–144 | Confirm whether/when the disclosure scheme commenced and keep it outside return computation unless separately approved. |
| FA2026 clause 161 | Confirm the historical Finance Act 2025 correction and whether it affects any tracked provision. |
| FA2026 clauses 5 and 6 (sections 139 and 140B, effective 1 March 2026) against the candidate ITR-1 adapter | These clauses change the AY 2026-27 return due-date and revised/updated-return workflow. The candidate adapter deliberately leaves `FilingStatus/ReturnFileSec` empty and takes `ItrFilingDueDate` only from a confirmed `ITR_DUE_DATE` fact, while the pinned schema fixes that field's pattern to `2026-07-31`. Confirm the due date and the filing-section code list that apply, and whether the schema constant and the Act agree (R4: raise any difference, do not reconcile silently). |

No statutory computation may be enabled from this register alone.
