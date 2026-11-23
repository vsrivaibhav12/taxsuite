# Salary — legal source register (AY 2026-27, Income-tax Act, 1961)

Status: **DRAFT FOR CA REVIEW — NO PROVISION IN THIS PACKAGE IS CA-APPROVED.**
Prepared 23 November 2026. Rules R1–R4 and R7 of AGENTS.md apply; this register extends
`knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR-1_LEGAL_SOURCE_MATRIX.md` (LSR-ITR1-01…08)
and does not replace it.

## 1. Framework

| Item | Value |
| --- | --- |
| Previous year | FY 2025-26 (1 April 2025 – 31 March 2026) |
| Assessment year | AY 2026-27 |
| Statute | Income-tax Act, 1961, as it stood for AY 2026-27 |
| Subordinate law | Income-tax Rules, 1962, as amended and applicable to AY 2026-27 |
| Amending enactment held | Finance Act, 2025 (Act No. 7 of 2025) |
| Related-track sources | Income-tax Act 2025 and Income-tax Rules 2026 are Track B sources and are not cited for AY 2026-27 salary computation. Finance Act 2026 is no longer categorically excluded: Stage 0A records that its s.2/First Schedule Part I-A contains AY 2026-27 annual-rate provisions, while its clauses 4–34 amend the 1961 Act mainly in procedural, transitional, penalty and proceeding areas. None is used as a salary parameter in this package without a CA provision-level decision. See `docs/statutory/FA2026_APPLICABILITY_REGISTER.md`. |

## 2. How to read the statements in this package

Every legal statement in the other documents carries one of these bases:

| Basis | Meaning |
| --- | --- |
| `VERIFIED_ARCHIVED` | Read directly in source bytes held in this repository, with the file hash given below. Still needs CA confirmation of interpretation. |
| `DRAFTER_UNVERIFIED` | Written from the drafter's general knowledge of the 1961 Act because the source bytes are **not** held. It may be wrong or out of date. It must not be implemented, released or used as an expected result until the matching source is archived and a CA confirms it (R2: `LEGAL_SOURCE_REQUIRED`). |

Nothing was inferred from a mirror, a commentary or a web page. No access restriction was bypassed and
no new download was attempted in this increment (see section 5).

## 3. Sources held (archived bytes)

| Source ID | Instrument | File | SHA-256 | Retrieved | Applicability to AY 2026-27 salary |
| --- | --- | --- | --- | --- | --- |
| `FA-2025-ENACTED` | Finance Act, 2025 — Act No. 7 of 2025, assented 29 March 2025; Gazette of India Extraordinary, Part II, Sec. 1; e-Gazette `CG-DL-E-29032025-262125`; URL `https://egazette.gov.in/WriteReadData/2025/262125.pdf` | `knowledge-base/03_Finance_Acts/Finance_Act_2025.pdf` | `6eb45d58a1859b5a25ab3d4ce9a56726121662d76b2ce3ee3b87b66274d42dd6` | 2026-11-21 | Amendments to the 1961 Act; provision-specific commencement (section 1) |
| `NOTIF-ITR-AY2026-27-NO45` | Notification No. 45/2026, G.S.R. 226(E), 30 March 2026 — Income-tax (Second Amendment) Rules, 2026; in force 31 March 2026, applies to returns for AY 2026-27 | `knowledge-base/06_Circulars_Notifications/Notification_No_45_2026_1962_Rules.pdf` | `b7ca15d6ca15c16ac8ad8c62cce86bc4b50b9208bcc07370298bff8515911964` | recorded in `source_manifest.json` | Amends rule 12 and substitutes Form ITR-1 (filing form). Not a salary-valuation source. |
| `ITR1-VALIDATION-AY2026-27` | ITR 1 Validation Rules for AY 2026-27, Version 1.0, 15 May 2026 (Directorate of Income Tax (Systems), CBDT e-Filing Project); read in Phase 9A.4 | `knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1/ITR-1_Validation_Rules_AY_2026-27_V1.0.pdf` | `fd0e447af6c0a6ed43c29697722c4d469f42d5e7a0bad54e21bd4600803a100a` | Downloaded 2026-11-15 (retrieval log); title page read by the drafter; **no named-person identity confirmation and no CA source confirmation yet**, so statements drawn from it stay `DRAFTER_UNVERIFIED` | **Technical validation behaviour only (R4).** Rules 57, 58 and 163 concern the entertainment allowance (section 4.2). It shows what the return utility accepts; it does not state the meaning of section 16(ii). |

### 3.1 What the Finance Act 2025 bytes were read for (`VERIFIED_ARCHIVED`)

Text was extracted from the archived PDF and searched for every amendment to the provisions in scope.
Findings, which a CA must re-read in the PDF:

| Provision | Finding in Finance Act 2025 | Commencement stated in the Act |
| --- | --- | --- |
| s.15, s.16 | **No amendment** found. | — |
| s.17(1), s.17(3) | **No amendment** found. | — |
| s.17(2) | Clause 9: in sub-clause (iii), paragraph (c), "fifty thousand rupees" is replaced by "such amount as may be prescribed"; in the proviso after sub-clause (viii), clause (vi), long line, item (B), "two lakh rupees" is replaced by "such amount as may be prescribed". | With effect from 1 April 2026 (that is, AY 2026-27 onward). |
| s.10(13A), s.10(5), s.10(10), s.10(10AA), s.10(14) | **No amendment** found. Clause 6 amends only other clauses of section 10 ((4D), (4E), (4F), (4H), (10D), (23FE), (34B) and (50), and inserts (12BA)); none is a salary exemption in scope. | various |
| s.57 / s.57A | **No amendment** found (family pension is income from other sources and out of scope). | — |
| s.115BAC(1A) | Clause 25 (with effect from 1 April 2026): clause (iii) added — for any previous year relevant to an assessment year beginning on or after 1 April 2026, tax on total income at: up to ₹4,00,000 nil; ₹4,00,001–8,00,000 5%; ₹8,00,001–12,00,000 10%; ₹12,00,001–16,00,000 15%; ₹16,00,001–20,00,000 20%; ₹20,00,001–24,00,000 25%; above ₹24,00,000 30%. | 1 April 2026 |
| s.87A | Clause 20 (with effect from 1 April 2026): rebate limits for the new regime raised (total income up to ₹12,00,000; rebate up to ₹60,000). Out of scope for the salary head. | 1 April 2026 |
| s.115BAC(2) and s.115BAC(1A) conditions | **No amendment** to the conditions on exemptions and deductions found. | — |

Consequences recorded in this package:

1. The 4/8/12/16/20/24 lakh slab table belongs to the **regime** milestone, not to salary income, but it confirms that
   AY 2026-27 is the first year of this table.
2. The two monetary limits in section 17(2) become "such amount as may be prescribed" from 1 April 2026 (Finance Act 2025, clause 9,
   `VERIFIED_ARCHIVED`). That date is the first day of the AY 2026-27 assessment year but the day after the end of its previous year
   (FY 2025-26), so the limits are tracked for the following tax year and are **not an AY 2026-27 blocker** (working design,
   scope D-02; CA approval pending). The prescribing instrument has now been identified from the owner's brief (section 4.1,
   `NOTIF-133-2025`) but is not archived, and its amounts are not applied to AY 2026-27. Perquisites that depend on a limit stay
   outside the release through scope D-01.
3. Finance Act 2025 changes nothing for section 16, section 10(13A) or section 17(1)/(3). The standard-deduction,
   HRA, entertainment-allowance and professional-tax positions therefore rest entirely on the not-archived 1961 Act text
   and on earlier Finance Acts (`B-01`, `B-02`, `B-03`).

## 4. Sources required and not held (blockers)

Each blocker is a `LEGAL_SOURCE_REQUIRED` ticket in the sense of R2. Status `NOT_ARCHIVED` means no bytes are held.

| ID | Source needed | Provisions it supplies | Status | Why it cannot be bypassed |
| --- | --- | --- | --- | --- |
| `B-01` | Income-tax Act, 1961 consolidated text as applicable to AY 2026-27 (official, with retrieval metadata and hash). The recorded URL (`LAW-1961-ACT-CONSOLIDATED-FA2026`) is an edition indexed to Finance Act 2026 and is **not** confirmed as the AY 2026-27 text. | ss.10(5), 10(10), 10(10AA), 10(13A), 10(14), 15, 16(ii), 16(ia), 16(iii), 17(1), 17(2), 17(3), 115BAC, 288A | `NOT_ARCHIVED` — official host returned HTTP 403 on 2026-11-15 and again on retry 2026-11-21 (`retrieval_retry_2026-11-21.json`) | Primary law. No mirror or commentary may substitute (R4, SOURCE_HIERARCHY). |
| `B-02` | Finance (No. 2) Act, 2024 — amendments to s.16(ia) and s.115BAC(1A) (standard deduction under the new regime) and any related amendments. | The amount of the new-regime standard deduction and how s.16(ia) is made to differ by regime | `NOT_ARCHIVED` — never collected | The ₹75,000 figure used in the draft cases rests on it. Without the enacted text the figure is `DRAFTER_UNVERIFIED`. |
| `B-03` | The earlier Finance Acts that introduced and revised the old-regime standard deduction (the drafter recalls ₹50,000 but holds no source) and the entertainment-allowance and tax-on-employment wording of s.16. Alternatively the consolidated Act at B-01 reproduces them. | s.16(ia), s.16(ii), s.16(iii) | `NOT_ARCHIVED` | Needed unless B-01 is obtained and reconciled. |
| `B-04` | CBDT notification(s) prescribing the "such amount as may be prescribed" limits in s.17(2) from 1 April 2026, and the corresponding amendment to rule 3 of the 1962 Rules. | s.17(2)(iii)(c) and proviso limb (B) thresholds; rule 3 (rules 3C and 3D per the identified notification) | `NOT_ARCHIVED` — instrument **identified** as Notification No. 133/2025 (section 4.1) from the owner's brief; no bytes, hash, identity check or CA source confirmation exist | Needed to track the following tax year; **not** an AY 2026-27 blocker (scope D-02). Not to be applied to AY 2026-27 without a documented CA interpretation. |
| `B-05` | Income-tax Rules, 1962 principal text and amendment chain to 31 March 2026, in particular rule 2A (HRA), rule 2B (leave travel concession), rule 2BB (prescribed allowances) and rule 3 (valuation of perquisites). The user brief names rules 2A, 2BB and 3; rule 2B is added because section 10(5) depends on it. | s.10(13A), s.10(5), s.10(14), s.17(2) | `NOT_ARCHIVED` (`KB-001`, `02_Rules/1962_Rules/README.txt`: `NOT_COLLECTED`) | Subordinate law that supplies every percentage, city list and allowance amount. |
| `B-06` | CBDT circulars / instructions on HRA (landlord PAN where annual rent exceeds ₹1,00,000), on TDS on salary and Form 12BA, and any circular on the new-regime default and the employee's regime declaration (Form 12BAA). | Evidence requirements, employer TDS regime | `NOT_ARCHIVED` — circular numbers not identified (`KB-003`) | Evidence rules and Form 16 interpretation. |
| `B-07` | Notification fixing the monetary limit for exemption of leave encashment on retirement (s.10(10AA)) and any other notified s.10 salary limits. | s.10(10AA) | `NOT_ARCHIVED` | Deferred component only; listed so it is not forgotten. |
| `B-08` | Section 288A rounding text (total income) and the stage at which rounding applies (`KB-011`). | rounding | `NOT_ARCHIVED` (`LEGAL_SOURCE_REQUIRED`) | Rounding must come from law (R6, R8). |
| `B-09` | Genuine authorised Form 16 samples for the layouts the parser must read, and the official Form 16 prescribed format (rule 31 and the annexures). | Form 16 Part B structure | `NOT_COLLECTED` (`SAMPLE_SUBMISSION_CHECKLIST.md`) | The parser is validated only against synthetic layouts. |

### 4.1 Identified source, not archived: `NOTIF-133-2025` (blocker `B-04`)

Status: **`IDENTIFIED_NOT_ARCHIVED`.** The identification below was supplied in the Phase 9A.3 brief; the drafter has not seen the
notification, did not retrieve it and has not checked it against any official copy. Every field is therefore a claim to be
checked against the bytes. It must not be marked archived, and no parameter may cite it as `VERIFIED_ARCHIVED`, until the actual bytes,
SHA-256, retrieval record, identity check by a named person and the CA's source confirmation are recorded (`SOURCE_ACQUISITION_RECORDS.md`).

| Field | Value (as supplied; unverified) |
| --- | --- |
| Source ID | `NOTIF-133-2025` |
| Instrument | Notification No. 133/2025, G.S.R. 555(E) |
| Date | 18 August 2025 |
| Provisions identified | Rules 3C and 3D inserted into the Income-tax Rules, 1962 by this notification (as supplied; what each rule prescribes is **to be read from the bytes**, the drafter does not assert it) |
| Statutory link | Finance Act 2025, section 9 (archived and `VERIFIED_ARCHIVED`): the amendments to section 17(2) have effect from **1 April 2026** |
| Amounts mentioned in the brief | ₹4 lakh and ₹8 lakh (what each amount limits is **not recorded** until the bytes are read) |
| Archive status | `NOT_ARCHIVED`: bytes, SHA-256, retrieval timestamp (UTC and Asia/Kolkata), identity check and CA confirmation are all blank |
| Hash | `null` |
| Route | By the CA's Q1 decision: Gazette of India (e-Gazette) or the CBDT notifications page, never a mirror |

How it relates to AY 2026-27 (working design, not approved):

1. **Future-year relevance, kept distinct.** AY 2026-27 assesses income of FY 2025-26, which ends on 31 March 2026. The provisions take
   effect on 1 April 2026, so the identified notification governs the following tax year, which is under the Income-tax Act, 2025
   framework unless a savings provision carries the 1961 Act forward (R3; section 536 savings are outside this package).
2. **The ₹4 lakh and ₹8 lakh amounts are not AY 2026-27 thresholds.** They are not entered as parameters of the proposed
   AY 2026-27 release, are not used by any candidate fixture, and are not applied to any perquisite for AY 2026-27 without a
   documented CA interpretation (decision Q18, blank).
3. **No release dependency.** The proposed release manifest lists the notification as an identified, not archived, tracking source
   with no hash; the release cannot cite it as authority.
4. **Open check for the CA.** Whether any part of Notification 133/2025 or rules 3C/3D has effect for FY 2025-26 is read from the
   bytes and decided by the CA, not assumed either way.

#### Commencement distinction (Phase 9A.4, record only)

| Instrument | What it does (as identified) | Commencement | Status of the statement |
| --- | --- | --- | --- |
| Finance Act 2025, section 9 (clause 9 of the Act) | In section 17(2), sub-clause (iii) paragraph (c): "fifty thousand rupees" replaced by "such amount as may be prescribed"; in the proviso after sub-clause (viii), clause (vi), long line, item (B): "two lakh rupees" replaced by "such amount as may be prescribed" | With effect from **1 April 2026** | `VERIFIED_ARCHIVED` (read in the archived Finance Act 2025 bytes) |
| Notification No. 133/2025, G.S.R. 555(E), 18 August 2025 | Inserts rules 3C and 3D in the Income-tax Rules, 1962 (per the owner's identification) | Its own commencement is **not known** to the drafter; it is not archived | `IDENTIFIED_NOT_ARCHIVED` |

The two dates differ: the Act's amendment starts on 1 April 2026, and the notification was published on 18 August 2025 (as supplied). The
rules therefore exist before the Act's amendment takes effect, and nothing in this package treats the rules' publication date as the
commencement of the perquisite limits. The commencement of the rules is read from the bytes.

**Proposed AY 2026-27 treatment (Q18, unapproved):** because the Act's amendment starts on 1 April 2026, after the end of the previous
year (FY 2025-26), the **pre-amendment thresholds are retained** for AY 2026-27: the amounts in the words replaced by section 9
("fifty thousand rupees" and "two lakh rupees"), which are visible in the archived Act. This is a proposal for CA confirmation. Every
perquisite that depends on a threshold remains outside the release through scope D-01; the notification's amounts are not applied.
The notification stays `IDENTIFIED_NOT_ARCHIVED` until its bytes, SHA-256, identity check by a named person and the CA's source
confirmation are recorded.

### 4.2 ITR-1 validation rules and section 16(ii) (Phase 9A.4; informs Q19)

Read from the archived validation rules (Version 1.0, 15 May 2026), paraphrased: rule 57 states that under the old regime, for
Central Government, State Government and PSU employees, the entertainment allowance is allowed up to ₹5,000 or one-fifth of
salary, whichever is lower; rule 58 states that under the old regime no entertainment allowance is allowed to employees other than
Central Government, State Government and PSU; rule 163 states that under the new regime the allowance must not exceed zero. The
ITR-1 schema's employer-category enumeration lists `CGOV`, `SGOV`, `PSU`, `PE`, `PESG`, `PEPS`, `PEO`, `OTH` and `NA`, and caps the
entertainment-allowance field at 5000.

| Question | Statutory wording (section 16(ii)) | Return-utility validation (ITR-1 rules 57, 58) |
| --- | --- | --- |
| Who is eligible | The Act text is **not archived** (B-01). The drafter's recollection, unverified, is that the deduction is for a Government employee | Central Government, State Government and PSU employees |
| Limits | Not archived. Draft: lower of ₹5,000, 20% of salary exclusive of allowances and perquisites, and the allowance received | Lower of ₹5,000 and one-fifth of "salary"; the allowance received is not mentioned |
| Authority | Primary law (R4) | Technical validation for serialisation; does not control the meaning of law (R4) |

The return utility's wording is not a settlement of the statutory question and the package does not treat it as one. If the Act's
wording and the utility differ, R4 requires raising it and not silently reconciling it. The working-design parameter
`SAL.EA.ELIGIBLE_EMPLOYER_CATEGORIES` stays `DRAFTER_UNVERIFIED` and is not changed; decision Q19 is blank.

## 5. Retrieval policy followed in this increment

- In Stage 0A (2026-11-23), Finance Act 2026 was research-retrieved from the official e-Gazette into ignored development storage to reconcile the prior blanket exclusion. It is **not** archived in the knowledge base and does not close any salary source blocker. The official Act 1961 and Rules 1962 hosts still returned HTTP 403 in automated attempts, and AGENTS.md and the source hierarchy forbid bypassing access controls or substituting a secondary copy.
- To close `B-01`…`B-09` the owner can run `knowledge-base/tools/fetch_official_sources.py` on an internet-connected workstation where retrieval is allowed, or supply the official bytes. Each result must be stored immutably, hashed, identity-checked and entered in `source_manifest.json` (id, URL, title, instrument number, publication date, effective dates, retrieval timestamp, size, SHA-256, reviewer status).
- Decision requested (CA question Q1): approve a permitted retrieval route for B-01, B-02, B-04 and B-05, or supply the bytes. In the same sitting, the CA should review the Stage 0A Finance Act 2026 applicability register before any salary-related FA 2026 clause is used.

## 6. Provision register

For each provision: the basis of the statement, the source it needs, and what the release may do with it.
"Draft content" is the drafter's reading and is **not** an authority.

| Provision | Subject | Draft content (`DRAFTER_UNVERIFIED` unless stated) | Source needed | Release use |
| --- | --- | --- | --- | --- |
| s.15 | Chargeability of salary | Salary is chargeable on due or receipt basis, whichever is earlier, and arrears only once. | B-01 | Defines the head; arrears are deferred (D-12 in supported scope). |
| s.17(1) | Salary | Wages, annuity or pension, gratuity, fees, commission, perquisites or profits in lieu, advance of salary, leave encashment, annual accretion to a provident fund balance above the limit, contributions by employer above limits and specified items. | B-01 | Included with restrictions (see scope). |
| s.17(2) | Perquisites | Enumerated sub-clauses (i)–(viii) including rent-free accommodation, concessions, benefits under (iii), employer-paid obligations (iv), employer-paid assurances (v), specified securities and sweat equity (vi), excess employer contributions (vii), other fringe benefits or amenities (viii). Clause letters for (iv) and (vi) are used by the draft cases and must be confirmed. `VERIFIED_ARCHIVED`: two monetary limits became "as may be prescribed" from 1 April 2026 (section 3.1). | B-01, B-04, B-05 | Only 17(2)(iv) with an evidenced amount is included; the rest is deferred or blocking. |
| s.17(3) | Profits in lieu of salary | Compensation due or received on termination or modification of employment, amounts due or received other than a provident fund and similar exclusions, and certain pre-employment payments. | B-01 | Only compensation on termination under 17(3)(i) with no exemption claimed. |
| s.16(ia) | Standard deduction | Lower of salary and a fixed amount: ₹50,000 under the old regime; ₹75,000 under s.115BAC(1A) from the Finance (No. 2) Act 2024 changes. | B-01, B-02, B-03 | Included. Figures held as rule parameters pending B-02/B-03. |
| s.16(ii) | Entertainment allowance | Government employees only; lower of ₹5,000, 20% of salary exclusive of allowances and perquisites, and the allowance received. | B-01, B-03 | Included with restrictions (old regime, government employer). |
| s.16(iii) | Tax on employment | Deduction of tax on employment within the meaning of article 276 of the Constitution paid by the assessee in the year. | B-01 | Included (old regime); ceiling under art. 276 is a CA question (Q10). |
| s.10(13A), rule 2A | House rent allowance | Least of HRA received, 50% (metro) or 40% of salary, and rent paid less 10% of salary. City list and the meaning of "salary" in rule 2A are rule text. | B-01, B-05, B-06 | Included with restrictions (old regime, 12 months, one residence). |
| s.10(5), rule 2B | Leave travel concession | Exemption for travel within India for two journeys in a block of four calendar years, limited to economy air / rail fare. | B-01, B-05 | Deferred. |
| s.10(14), rule 2BB | Prescribed allowances | Allowances in the nature of expense reimbursement and specified fixed-amount allowances. | B-01, B-05 | Deferred; any claim blocks. |
| s.10(10), s.10(10AA), s.10(10C), s.10(10A) | Gratuity, leave encashment, VRS, commuted pension | Retirement-benefit exemptions with limits. | B-01, B-07 | Deferred; any claim blocks. |
| s.115BAC(1A), (2) | New regime | Conditions list exemptions and deductions that are not allowed under the regime, which include s.10(5), s.10(13A), most of s.10(14), and s.16 other than s.16(ia). The exact list and its exceptions must be read from the Act. | B-01 | Drives regime availability (see `SALARY_REGIME_COMPARISON.md`). |
| s.288A | Rounding of total income | Rounding to the nearest ten rupees applies to total income, not to the salary head. | B-08 | No rounding inside the salary head. |

## 7. Preservation requirements for the future archive

When any source in section 4 is obtained: save the bytes unchanged under `knowledge-base/` in the folder named by its
category; never overwrite an earlier version; record the SHA-256 and retrieval timestamp (Asia/Kolkata); add the
manifest entry; update `ITR-1_LEGAL_SOURCE_MATRIX.md`; and only then change the basis of the related statements in this
package from `DRAFTER_UNVERIFIED` to `VERIFIED_ARCHIVED`, with the CA's confirmation recorded in
`SALARY_CA_DECISION_REGISTER.md`.
