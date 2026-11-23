# Source acquisition records — B-01, B-02, B-04, B-05, B-06

Status: **PREPARATION ONLY. Nothing was retrieved.** Prepared 23 November 2026. No script was run, no network request was made, no
legal source bytes were added or changed. Each record below is a prepared form: the fields marked **TO BE RECORDED** stay empty until
a person acquires the document. Statements labelled *drafter's understanding* are unverified recollection or repository-derived
and carry no legal weight until the bytes are archived and the CA confirms them (`SOURCE_HIERARCHY.md`: AI memory ranks last).
Retrieval route for every record depends on the CA's Q1 decision (`Q1_RETRIEVAL_DECISION_DRAFT.md`); until then no route is
authorised.

Context: AY 2026-27 means income of FY 2025-26 (1 April 2025 to 31 March 2026) assessed under the Income-tax Act, 1961 and the
Income-tax Rules, 1962 (R3). Tax Year 2026-27 under the Income-tax Act, 2025 is a separate framework and must not be cited.

## Common fields (apply to every record; all TO BE RECORDED at acquisition)

| Field | Value |
| --- | --- |
| Acquired by (name / role) | ______ |
| Route used (official host and exact URL, with final URL if redirected) | ______ |
| Retrieval date-time, UTC and Asia/Kolkata | ______ / ______ |
| File name as saved; size in bytes | ______ |
| SHA-256 of the saved bytes | ______ |
| Storage path (immutable, never overwriting; hash in the name) | ______ |
| Identity read from the bytes (title, instrument number, date, edition), with page numbers | ______ |
| Identity confirmed by (name) / date | ______ |
| Manifest entry added by reviewed commit (id) | ______ |
| CA confirmation of provisions read (name / date) | ______ |
| Resulting status | `NOT_RETRIEVED` until all rows above are complete, then `VERIFIED_ARCHIVED` only on CA confirmation |

---

## B-01 — Income-tax Act, 1961 as applicable to AY 2026-27

**Needed for.** Every salary provision: ss.10(5), 10(10), 10(10AA), 10(13A), 10(14), 15, 16(ia), 16(ii), 16(iii), 17(1), 17(2),
17(3), 115BAC and, with it, s.288A (blocker B-08, closed by the same bytes). Specification sections 3 to 6; register rows
`LAW-1961-ACT-CONSOLIDATED` and the HRA, perquisite and standard-deduction parameters.

**Document required.** A consolidated text of the Income-tax Act, 1961 whose stated "as amended up to" point and amendment history
let the CA determine the wording in force for AY 2026-27, or, failing a suitable consolidation, the principal Act plus every
amending Act needed to reconstruct that wording (reconstruction by a CA-reviewed dated note).

**Existing URL.** `https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_1961_as_amended_by_fa_act_2026-1-pdf`
(manifest id `LAW-1961-ACT-CONSOLIDATED-FA2026`). **This is the wrong edition for sole reliance** (see below). HTTP 403 on
2026-11-15 and 2026-11-21; no bytes held.

**Amendment cut-off (proposed, for CA approval; Q-numbers refer to the review pack).**
- *Include* any amendment of the listed provisions that by its own commencement clause applies to income of FY 2025-26 or to AY
  2026-27, including amendments expressed as "with effect from 1 April 2026" (for example, Finance Act 2025, clause 9, which
  applies the section 17(2) limits from 1 April 2026; archived and verified in the register). The amending Acts to be checked
  include, at minimum: Finance Act 2025; Finance (No. 2) Act, 2024; any earlier Act that last changed each listed provision. The CA
  states in writing, per provision, which amending Act supplied the wording used.
- *Exclude* any amendment whose commencement is on or after 1 April 2027 (AY 2027-28 onward).
- *Exclude* the Income-tax Act, 2025 and its rules entirely (Tax Year 2026-27 framework; R3).
- *Finance Act 2026 — provision-by-provision only (Stage 0A correction):* Finance Act 2026 must not be categorically excluded.
  Its s.2 and First Schedule Part I-A expressly contain AY 2026-27 annual-rate provisions, while clauses 4–34 amend the 1961 Act
  with clause-specific dates, many of which are procedural, transitional, penalty or proceeding clarifications. The CA must decide
  each listed provision's AY 2026-27 applicability from the enacted text. See `docs/statutory/FA2026_APPLICABILITY_REGISTER.csv`.
  Until that CA decision is recorded, FA 2026 text embedded in a later consolidated edition is not an editable stand-in for the
  missing AY 2026-27 Act source and is treated as `RESEARCH_RETRIEVED_NOT_ARCHIVED`.
- *Handling of numbering:* the edition's section numbering must be checked for renumbering or omission; the register cites 1961
  numbering only.

**Later-edition content that must be excluded from the specification unless the CA approves it.**
1. Text introduced by Finance Act 2026 into ss.10, 15, 16, 17 or 115BAC.
2. Any provision inserted or substituted with effect from 1 April 2027.
3. Any cross-reference to the Income-tax Act, 2025 or to a "tax year" instead of a "previous year / assessment year".
4. Editorial notes, "w.e.f." summaries or commentary added by the publisher that are not enacted text (they are not law).

**Alternative official routes (to be confirmed by the CA; none authorised).** India Code (Legislative Department) for the Act and
its amendment history; e-Gazette for each amending Act (the route that produced the Finance Act 2025 file); the Income Tax
Department's own publication of an earlier edition if one exists on its site. The retry log notes that India Code's search timed
out in an automated session and suggests an interactive browser session.

**Identity expectation (drafter's understanding; to be checked against the bytes).** Title "The Income-tax Act, 1961" (Act No. 43 of
1961); the file states an amended-up-to point; page 1 and the arrangement of sections visible.

**Verification evidence required.** The common fields; a statement of the edition/amended-up-to date; the per-provision CA note
above; CA confirmation that the text of each listed provision matches the register's draft interpretation or a recorded
correction; if reconstruction is used, the list of amending Acts with their own B-records.

**Status:** `NOT_RETRIEVED`. Blocks: Q2 to Q11 and Q13 to Q16 in practice (nearly every statutory parameter).

---

## B-02 — Finance (No. 2) Act, 2024

**Needed for.** The new-regime standard deduction: amendments to s.16(ia) and s.115BAC(1A) (draft 75,000 new regime; 50,000 old
regime). Register row `FA-NO2-2024`; parameter `SAL.STANDARD_DEDUCTION.NEW`.

**Document required.** The enacted text of the Finance (No. 2) Act, 2024, as published in the Gazette of India.

**Existing URL.** None configured. The exact e-Gazette document URL is not known to the drafter and is not guessed here.

**Identity expectation (drafter's understanding only; verify from bytes).** An Act of 2024, long title "to give effect to the
financial proposals of the Central Government for the financial year 2024-2025", assented to in August 2024. The Act number, date
of assent and gazette number are **to be read from the bytes**, not taken from this record.

**Cut-off / scope.** Include the clauses amending s.16(ia) and s.115BAC (and any consequential amendment of the listed provisions);
read their commencement clauses to confirm they apply from AY 2025-26 and therefore to AY 2026-27. Exclude all unrelated
provisions (they are archived with the file but not relied on).

**Route.** e-Gazette (same route as Finance Act 2025); India Code as a cross-check. CA to confirm both as "clearly official".

**Verification evidence required.** Common fields; page-1 identity check as was done for the Finance Act 2025; CA mapping of the
amending clauses to s.16(ia)/s.115BAC(1A) and of their commencement. Also record whether Finance Act 2025 or a later Act changed the
same provisions (so the wording used is the latest in force for AY 2026-27).

**Status:** `NOT_RETRIEVED`.

---

## B-04 — Section 17(2) prescribed limits and corresponding rule 3 amendments

**Instrument identification (Stage 0A reconciliation).** The owner brief identifies the instrument as **Notification No. 133/2025,
G.S.R. 555(E), 18 August 2025**, said to insert Rules 3C and 3D in the Income-tax Rules, 1962. That identification is retained as
`IDENTIFIED_NOT_ARCHIVED`, not guessed. The exact bytes, instrument identity, own commencement clause and amounts have not been
read or confirmed; no number, date or amount beyond the supplied identification may be treated as verified until acquisition.

**Needed for.** Specification section 5.3 (perquisites under s.17(2)); register row `CBDT-NOTIFICATION-17-2-LIMITS`; rule 3
valuation; cases C14 to C16 remain `BLOCKED` until this closes.

**Document required (after identification).** The Gazette text of each identified notification; the text of rule 3 as amended and
in force for FY 2025-26 / AY 2026-27 (also needed under B-05).

**Existing URL.** None.

**Route (to be confirmed by the CA).** e-Gazette, Extraordinary, Part II Section 3(ii) for CBDT notifications; the CBDT notifications
page on the Income Tax Department site (blocked to automated access; manual browser download only if the CA approves).

**Identity expectation.** The owner brief identifies Notification No. 133/2025, G.S.R. 555(E), 18 August 2025; that identification is
compared with the bytes and confirmed by the CA.

**Scope / cut-off.** Only the amounts and their effective date (from 1 April 2026 per the archived Finance Act 2025) and any change
to rule 3 made together with them. Exclude later notifications effective after 31 March 2026 for Tax Year purposes under the 2025
Act, unless the CA states they apply to AY 2026-27.

**Verification evidence required.** The owner brief's written identification; the common fields; CA confirmation that
the amounts apply to AY 2026-27 and how they interact with the unchanged old amounts (Q-number to be confirmed in the review pack).

**Status:** `IDENTIFIED_NOT_ARCHIVED` → `NOT_RETRIEVED` until official bytes, hash and identity confirmation are recorded.

---

## B-05 — Income-tax Rules, 1962 and relevant amendment notifications

**Needed for.** Rule 2A (HRA exemption method), rule 2B (leave travel concession; s.10(5)), rule 2BB (prescribed allowances;
s.10(14)), rule 3 (perquisite valuation), and Rules provisions that set the metro-city list and thresholds. Register row
`RULES-1962-AMENDED`; parameters `SAL.HRA.*`, `SAL.HRA.METRO_CITIES` (no value is proposed), Q8 and Q13.

**Document required.** (1) The Income-tax Rules, 1962 (principal notification, with schedules); (2) every amending notification
affecting rules 2A, 2B, 2BB and 3 up to 31 March 2026; (3) a **dated consolidation** of those four rules prepared and reviewed by
the CA (`KB-001`), because a consolidated PDF of the Rules is not itself a gazetted text.

**Existing URL.** `https://www.incometaxindia.gov.in/income-tax-act-202511` is an HTML hub and is marked `download: false` in the
manifest; it returned HTTP 403 on 2026-11-21. It does not identify any rule document. **Do not use the 2026 Rules** (Tax Year
2026-27 framework) for AY 2026-27.

**Route (to be confirmed).** e-Gazette for each amending notification once its number and date are identified from an official list
(for example the CBDT notifications page, opened manually); India Code for the rules text where published. The official comparison
utility, if used, is an aid and not legal text.

**Identity expectation.** "Income-tax Rules, 1962" (original notification of 1962); for each amending notification, the number and
date come from the official list, not from this record.

**Scope / cut-off.** Rules in force during FY 2025-26 (the HRA and perquisite rules as they stood for AY 2026-27). Exclude: any rule
text from the Income-tax Rules, 2026; any amendment effective on or after 1 April 2026 only if it takes effect for a later
assessment year (the CA decides per rule, noting the 17(2) limits take effect from 1 April 2026 under B-04).

**Verification evidence required.** Common fields for each document; the list of amending notifications with numbers and dates (CA
approved); the dated consolidation signed by the CA; CA confirmation of the metro-city list and rule 2A percentages (Q8) from the
archived text.

**Status:** `NOT_RETRIEVED`. Principal source for Q8 (HRA), Q13 and the perquisite items.

---

## B-06 — CBDT circulars and instructions

**Prerequisite (blocking): instrument identification.** The relevant circulars and instructions have **not been identified**
(`KB-003`). **No circular number or date may be guessed or recalled.** The CA or owner must supply the circular numbers and dates
from the official circulars portal before retrieval. Until then the record is `INSTRUMENT_NOT_IDENTIFIED`.

**Subjects (not instruments).** HRA evidence (landlord PAN above the rent threshold) in the context of rule 2A; employer TDS on
salary and the employee's regime declaration (Form 12BAA); Form 12BA/perquisite reporting; any circular on the standard deduction
under the two regimes for FY 2025-26. These are subject areas for the CA to match to circulars. This record does not assert that a
circular exists on any of them.

**Existing URL.** `https://wmstatic-prd.incometaxindia.gov.in/circulars` (search portal; manifest `download: false`). Not retrieved.

**Route.** The CBDT circulars portal is the official source; e-Gazette only for notified instruments. Manual browser download only
if the CA approves (Q1), with the owner recording the hash.

**Scope / cut-off.** Circulars and instructions applicable to FY 2025-26 or AY 2026-27, each with its status (current,
superseded, withdrawn) recorded; exclude circulars under the Income-tax Act, 2025.

**Verification evidence required.** The CA's identification list (number, date, subject); the common fields per circular; status
and the CA's note of whether the circular affects computation (rules) or only evidence/reconciliation (Q12 and Q13).

**Status:** `INSTRUMENT_NOT_IDENTIFIED`.

---

## Summary of what each record needs before any bytes can be sought

| Record | Document identified? | Needs from CA/owner before acquisition |
| --- | --- | --- |
| B-01 | Yes (the Act); the right edition not settled | Route (Q1); amendment cut-off approval; per-provision decision on Finance Act 2026 content |
| B-02 | Yes (the Act by name); gazette URL not identified | Route (Q1) and exact e-Gazette document |
| B-04 | Yes — owner brief identifies Notification No. 133/2025, G.S.R. 555(E), 18 August 2025; official bytes not held | Official bytes, identity confirmation, own commencement clause and CA confirmation |
| B-05 | Principal Rules yes; amending notifications **not** listed | Official list of amending notifications; consolidation authorship |
| B-06 | **No** | Circular numbers and dates |

Out of scope here: B-03, B-07, B-08 (closed by B-01), B-09. No fixture, rule, release or source file was created or changed.
