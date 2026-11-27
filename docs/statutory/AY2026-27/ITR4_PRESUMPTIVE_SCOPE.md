# ITR-4 (presumptive: ss. 44AD / 44ADA / 44AE) — approved engineering scope, AY 2026-27

Status: **SCOPE APPROVED BY OWNER 2026-11-27. NO TAX RULE IS WRITTEN OR APPROVED.** This document
opens research; it does not authorise any production rule (R1, R2, R7, R9).

## 1. Framework (R3, R4)

| Item | Value |
| --- | --- |
| Previous year | FY 2025-26 |
| Assessment year | AY 2026-27 |
| Statute | Income-tax Act, 1961 and Income-tax Rules, 1962 as applicable to AY 2026-27 |
| Official form | ITR-4 AY 2026-27, schema `ITR-4_2026_Main_V1.1.json`, validation rules V1.0 (held in `knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_4/`) |
| Not applicable | Income-tax Act, 2025 / Rules 2026 (Tax Year 2026-27 track) |

Pin schema URL, retrieval date and SHA-256 from `source_manifest.json` before any adapter work (R10).

## 2. Approved scope (engineering)

In scope, in this order, each as a separate reviewable increment:

1. **Source register** for presumptive provisions (this document, section 4).
2. **Domain model and data entry** for presumptive inputs only: nature of business/profession, gross
   turnover/receipts split by mode of receipt, GSTIN turnover, books/financial particulars the schema
   requires. Inputs only, no computation.
3. **Engine module** (`packages/tax-engine/computation/`) and **ITR-4 adapter** (`ITR-005`) only after
   the rule release and CA fixtures below exist.

Explicitly **out of scope**: regular-books PGBP (ITR-3), depreciation, s.44AB audit and Form 3CD,
partnership/firm returns (ITR-5), Tally trial-balance import, ERI submission.

## 3. Schema anchors found (serialization only, R4/R5)

The pinned schema defines `ScheduleBP`, `PersumptiveInc44AD`, `PersumptiveInc44ADA`,
`PersumptiveInc44AE`, `GoodsDtlsUs44AE`, `NatOfBus44AD`, `NatOfBus44ADA`, `NatOfBus44AE`,
`TurnoverGrsRcptForGSTIN`, `FinanclPartclrOfBusiness`. Property names must not leak into tax logic.

## 4. LEGAL_SOURCE_REQUIRED tickets (R2)

Nothing below may be implemented until the exact source is archived and the CA answers.

| ID | Needed | Why |
| --- | --- | --- |
| LSR-ITR4-01 | s.44AD text as it stood for AY 2026-27 (eligibility, turnover limit, rate for digital vs other receipts, s.44AD(4)/(5) interplay) | Prescribed-rate calculation and eligibility |
| LSR-ITR4-02 | s.44ADA text and limit, eligible professions (Rule 6F list), rate | Profession computation |
| LSR-ITR4-03 | s.44AE text, per-vehicle presumptive amounts, heavy/other goods vehicle definitions | Transport computation |
| LSR-ITR4-04 | ITR-4 eligibility conditions (income cap, directorship, unlisted shares, foreign assets, brought-forward losses, s.115BAC interplay) from the AY 2026-27 form instructions | Routing: when ITR-4 is not permitted (must block, not guess) |
| LSR-ITR4-05 | Finance Act 2025 / Finance Act 2026 provision-level applicability to ss.44AD/44ADA/44AE | Per `FA2026_APPLICABILITY_REGISTER.md`; CA decision required |
| LSR-ITR4-06 | Validation Rules V1.0 entries for Schedule BP, 44AD/44ADA/44AE, GST turnover, financial particulars | Adapter blockers vs law |

## 5. Questions for the CA (add to the Q1-Q20 sitting as Q21 onward)

- Q21: confirm s.44AD eligibility conditions and the turnover limit applicable to the client mix.
- Q22: how digital versus other receipts are evidenced and split, and who confirms it.
- Q23: treatment of s.44AD(4) (opting out and the five-year lockout) — data the preparer must supply.
- Q24: which professions the firm wants supported under s.44ADA at launch.
- Q25: whether s.44AE is wanted at launch or deferred.
- Q26: presumptive income plus salary, other sources and capital gains in one ITR-4: supported combinations.
- Q27: the case when ITR-4 is not permitted: block with a message, or route to ITR-3 (out of scope).
- Q28: confirm GSTIN turnover and financial-particulars disclosures that are mandatory.

## 6. Gates before any code beyond data entry

1. Archived sources for LSR-ITR4-01…06 with hashes (`SOURCE_ACQUISITION_RECORDS.md` pattern).
2. CA answers Q21–Q28 recorded in a decision register.
3. Rule release per R7 and at least 6 CA-approved golden cases per supported path (R9), including
   turnover-limit and digital/cash-rate boundary cases.
4. Backlog: `TAX-PGBP-001` and `ITR-005` stay Not Started until 1–3 are met.
