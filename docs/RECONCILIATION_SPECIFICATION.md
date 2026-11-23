# Import reconciliation specification (for CA review)

Status: **implemented, not CA-reviewed.** Implementation: `packages/application/src/import-reconciliation.ts` (pure matcher) and `import-reconciliation-service.ts` (persistence and decisions). The matcher computes no tax, applies no tolerance and changes nothing.

## 1. Principles

1. Imported values are proposals. Reconciliation only compares them with entered schedules and confirmed Form 16 facts.
2. Amounts must agree to the paisa. There is no tolerance and no rounding.
3. **Amount alone never establishes identity.** A credit is paired only when deductor identity agrees as well (section 3).
4. Entered schedules are never modified by reconciliation or by a decision (asserted by API and browser tests).
5. Exact source records are preserved: each item links the imported fact ids and entered record ids it compared; each reviewer decision is stored with note, actor and time.
6. Each credit is counted once, however many sources report it.

## 2. Evaluation of the matching criteria

| Criterion | Where it is available | Used today | Gap and proposal for CA |
| --- | --- | --- | --- |
| TAN | AIS and Form 26AS records; Form 16 deductor | Yes, in the cross-source key `TAN|section|amount|date` that merges an AIS record and a Form 26AS record for one credit | Entered credits carry no TAN. Proposal: capture employer/deductor TAN on entered credits and salary so entered-to-import matching can use TAN, not only name |
| Deductor name | AIS, Form 26AS, entered `payer` | Yes, as the identity link between an imported credit and an entered one (normalised: case, punctuation and spacing ignored) | Names differ across sources (suffixes, abbreviations). A name that is absent or differs gives `NEEDS_REVIEW`, never an automatic pairing |
| Nature or section of payment | AIS, Form 26AS (`section`) | Yes, in the key. Section groups (for example `192`) drive the salary-TDS check against Form 16 | Entered credits have no section. CA to confirm section normalisation (for example `194A` vs `194 A`) |
| Financial year and dates | `transactionDate`; case assessment year | Yes. Dates are part of the key, so the same amount on different dates is a different credit. A credit dated outside the case financial year is flagged `NEEDS_REVIEW` (added 23 November 2026) | Real sources may report booking date and deposit date separately; CA to decide which date identifies a credit |
| Amounts | all | Yes, exact paisa | None |
| Source transaction references | AIS `recordId` (kept in the fact); Form 26AS booking or challan references (not in the contract) | Kept for display and audit; **not used for matching** | CA to decide whether an equal source reference should make two records the same credit, and which reference is authoritative |
| Duplicate and overlapping records | all imports | Yes: identical key within one source is `POSSIBLE_DUPLICATE` and counted once; an AIS and a Form 26AS record with the same key are one credit with two sources | Near-duplicates (same amount, one day apart) are different credits today; CA to confirm |

## 3. Rules by category

**TDS** (entered vs AIS vs Form 26AS vs Form 16)

1. Cluster imported TDS records by `TAN|section|amount|transactionDate`.
2. Pair a cluster with an entered TDS credit only when the entered credit has the **same amount and the same normalised payer name** as the cluster's deductor (and the imported name is non-empty). Result `MATCHED`.
3. An entered credit of the same amount whose payer differs or is empty is **not paired**: the item is `NEEDS_REVIEW`, names it as a candidate (`candidateEnteredIds`), and the entered credit is not reported separately.
4. A cluster with no entered credit is `MISSING_A` (not entered). An entered credit that no import supports is `MISSING_B`, raised only when AIS or Form 26AS was actually imported.
5. When both AIS and Form 26AS were imported and a credit appears in only one, `NEEDS_REVIEW` (reported only in one source).
6. Two or more identical records in one source: a `POSSIBLE_DUPLICATE` item; the credit counts once.
7. Entered TDS total vs Form 16 TDS, and Form 16 salary TDS vs imported section-192 credits (each once).

**Salary:** entered taxable salary (taxable if given, otherwise gross less exempt) vs Form 16 taxable salary vs AIS salary total, pairwise.

**Savings and fixed-deposit interest:** entered interest by category vs AIS total, questioned only when AIS was imported.

**Taxpayer prefill:** name (normalised), residential status, citizenship, identity category and assessment year vs the client and case records.

## 4. Statuses and decisions

Statuses: `MATCHED`, `MISMATCHED`, `MISSING_A` (not entered), `MISSING_B` (not in imports), `POSSIBLE_DUPLICATE`, `NEEDS_REVIEW`.

Reviewer decisions (permission `fact:confirm`; note of at least 5 characters; `If-Match` version): `ACCEPT` confirms the imported record(s) as tax facts; `CORRECT` confirms with a corrected amount (only where one imported amount can be corrected); `REJECT` refuses them; `ESCALATE` leaves them as proposals and flags the item. None changes an entered schedule; the preparer edits schedules separately.

## 5. Questions for the CA reviewer

1. Is deductor name plus amount an acceptable identity link while entered credits carry no TAN, or must TAN be captured first?
2. Which date identifies a TDS credit (transaction, booking or deposit date)?
3. Should an equal source transaction reference merge two records, and which reference is authoritative?
4. Are near-duplicates on adjacent dates ever the same credit?
5. Is exact-paisa agreement right for salary, or should declared rounding to a rupee be accepted for Form 16 comparisons?
6. How should AIS feedback status (`DISPUTED`, `CORRECTED`) change a comparison?
7. Should a credit dated outside the financial year ever be accepted, for example a TDS booked in the following year?

Test evidence: `packages/application/src/import-reconciliation.spec.ts` (26 cases including the identity and period rules), `apps/api/test/imports-reconciliation.integration.test.ts`, `e2e/09-imports.spec.ts`.
