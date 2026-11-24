# CA answer sheet — Q1 to Q20, salary, AY 2026-27

Status: **DRAFT FOR CA REVIEW. NOT A DECISION. NOT LEGAL ADVICE.** Prepared 24 November 2026 by an AI assistant for the CA reviewer, revised the same
day after the Income-tax Act, the Income-tax Rules and Notification 133/2025 were supplied. This sheet changes nothing in the frozen baseline
(commit `c587e2f`, `CA_REVIEW_PACK.md`, `SALARY_CA_DECISION_REGISTER.md`), fills no decision field and approves nothing (R2, R7, R9, R13).
**Record every decision only in `SALARY_CA_DECISION_REGISTER.md`.** Each question below is reproduced in full from `CA_REVIEW_PACK.md`, so this
document can be read on its own.

## 0. Read this first

1. **What changed since the first draft.** Most answers can now be tied to provision text, with page numbers. Eight points in section 2 correct
   or sharpen the pack, and one of them (the ₹75,000 standard deduction) is now resolved from a primary source.
2. **Two kinds of text.** The Act and Rules files are **Income Tax Department consolidations** printed from the CBDT website (the Act print is
   marked "Downloaded/Printed on 5/22/26 … www.incometaxindia.gov.in"). They are official-site texts, not the Gazette. The enacted Acts (Finance
   (No. 2) Act 2024, Taxation Laws (Amendment) Act 2025, Finance Act 2025) and Notifications 31/2023 and 133/2025 are Gazette texts. If the two
   ever differ, the Gazette controls (R4).
3. **Nothing here is `VERIFIED_ARCHIVED`.** Every file is `RETRIEVED_PENDING_IDENTITY_CONFIRMATION`: no named person has confirmed identity and
   the CA has confirmed no provision. The sections below say what I read; they do not replace the CA reading the same pages.
4. **The Act edition is "as amended by Finance Act, 2026".** It already shows Finance Act 2025 changes effective 1 April 2026 (so for AY 2026-27
   the earlier words must be recovered from the footnotes) and prints Finance Act 2026 changes in italics inside bold brackets. The text I
   extracted cannot show italics or brackets. In the sections used here (10(5), 10(10AA), 10(13A), 10(14), 15, 16, 17, 115BAC, 288A, 288B) the
   footnotes I could extract cite only Act 15 of 2024, Act 7 of 2025 and Act 29 of 2025, and none cites Finance Act 2026. That is a text search,
   not proof that nothing was changed. **The CA should look at those pages visually for bracketed Finance Act 2026 text.**
5. Page numbers are PDF pages of the archived files (see section 1). The Taxation Laws (Amendment) Act 2025 text layer is partly doubled; read its
   page images when confirming.
6. **A refined draft (`CA_ANSWER_SHEET_Q1_Q20_REFINED.md`, supplied in chat) has been merged here.** I checked its new claims. **Verified against
   the archive and accepted:** the ITR-1 validation rule allowing transport allowance up to ₹38,400 under the new regime (VAL rule 148, p.12), which
   corrects my earlier statement that VAL zeroes every 10(14) item; that Notification 133/2025 inserts rules 3C and 3D and does not amend rule 3;
   the Rule 2A city names and fractions; and the 288A/288B, 26C and 21AGA points. **Accepted as external leads (grade E), not read in full:**
   *Gestetner Duplicators* (a public case-report summary confirms the holding), CBDT Circular 8/2013, the Department's salary guidance, and
   article 276(2). **Where the refined draft goes beyond the pack, I have marked it as the CA's choice rather than adopting it:** supporting part-year
   occupancy in the first release (Q7) and the employer-paid professional-tax treatment (Q10). The refined draft omitted the full question text, the
   page citations and the evidence grades, which this sheet keeps.

### Evidence key

| Grade | Meaning | Weight |
| --- | --- | --- |
| **A** | Read directly in archived source bytes, with file and page | Strong, once the CA confirms the reading |
| **T** | Read in the ITR-1 Validation Rules: what the return utility accepts. Technical validation only | Corroboration, never authority (R4) |
| **E** | External authority named so the CA can obtain it (case law, CBDT circular, Department guidance, the Constitution). **Not in the archive.** Where I could check it publicly I say so; I did not read any of them in full | A lead to archive and read, not a citation |
| **M** | The drafter's recollection of law not held in the archive | A pointer, not a citation |
| **D** | A design, scope or governance choice. No statutory text decides it | The CA's call |

## 1. Sources read (all under `knowledge-base/`, hash in the file name)

| Short name | Source | File | SHA-256 | Pages |
| --- | --- | --- | --- | --- |
| **ACT** | Income-tax Act, 1961, CBDT consolidation "as amended by Finance Act, 2026", printed 22 May 2026 | `01_Legislation/1961_Act/Income-tax_Act_1961_cbdt_print_…__sha256-73d264fd.pdf` | `73d264fd…cb93` | 1,118 |
| **RULES** | Income-tax Rules, 1962, CBDT consolidation, version stamp 2026-04-01 | `02_Rules/1962_Rules/Income-tax_Rules_1962_cbdt_version_2026-04-01__sha256-e5ef4405.pdf` | `e5ef4405…15b3` | 629 |
| **N133** | Notification No. 133/2025, G.S.R. 555(E), 18 Aug 2025 (Income-tax (Twenty Second Amendment) Rules, 2025) | `06_Circulars_Notifications/Notification_No_133_2025_…__sha256-31478959.pdf` | `31478959…2d48` | 2 |
| **N31** | Notification No. 31/2023, S.O. 2276(E), 24 May 2023 | `06_Circulars_Notifications/Notification_No_31_2023_…__sha256-39597c79.pdf` | `39597c79…0a6e` | 1 |
| **FA2** | Finance (No. 2) Act, 2024, Act No. 15 of 2024 | `03_Finance_Acts/Finance_No2_Act_2024__sha256-16bf85c2.pdf` | `16bf85c2…c73a` | 104 |
| **FA25** | Finance Act, 2025, Act No. 7 of 2025 | `03_Finance_Acts/Finance_Act_2025.pdf` | `6eb45d58…2dd6` | 90 |
| **TLA25** | Taxation Laws (Amendment) Act, 2025, Act No. 29 of 2025 | `03_Finance_Acts/Taxation_Laws_Amendment_Act_2025_No29__sha256-efaae5fa.pdf` | `efaae5fa…00ba` | 4 |
| **VAL** | ITR-1 Validation Rules AY 2026-27, V1.0 | `04_Forms_and_Schemas/AY_2026_27/ITR_1/ITR-1_Validation_Rules_…pdf` | `fd0e447a…a100a` | 23 |

ACT and RULES are about 180 MB and 104 MB, so they are stored in `knowledge-base/` but excluded from git; re-verify them with the hashes above.
The Constitution (article 276) and the CBDT circulars are **not** held.

## 2. Corrections and discoveries (read these before the questions)

| # | Finding | Evidence | Affects |
| --- | --- | --- | --- |
| 1 | **The ₹75,000 new-regime standard deduction does reach AY 2026-27.** The first draft's worry (the s.16(ia) proviso named only clause (ii) of s.115BAC(1A)) is repaired by TLA25 s.3 (p.2): "or clause (iii)" inserted in that proviso, "deemed to have been inserted with effect from the 1st day of April, 2025". ACT p.86 prints the proviso as "clause (ii) [or clause (iii)] … seventy-five thousand rupees" with footnote 53, "Ins. by Act No. 29 of 2025". **For the CA:** the retrospective date is odd for a clause that applies from AY 2026-27; confirm it reads as intended. | **A** | Q4 |
| 2 | **Rule 2A "salary" is partly what the pack drafts, partly not.** Rule 2A (Explanation (i)) defines "salary" by reference to rule 2(h) of Part A of the Fourth Schedule: "dearness allowance, if the terms of employment so provide, but excludes all other allowances and perquisites" (ACT p.1100). **Wrong in the draft:** the DA wording ("forming part of retirement benefits"). **Right in the draft, on case law rather than text:** the rule has no commission wording, but in *Gestetner Duplicators (P.) Ltd. v. CIT* (1979) 117 ITR 1 (SC) the Supreme Court held that remuneration fixed under the employment contract as a percentage of turnover falls within rule 2(h) "salary" (confirmed today against public case reports, judgment not archived). Because rule 2A imports rule 2(h), the turnover-commission limb is defensible, **limited to contractually fixed-percentage turnover commission**, not any incentive or bonus. Caution: the judgment was about provident-fund contributions, and it says the s.17 and rule 2(h) definitions serve different purposes | **A**, **E** | Q6, Q8, Q17 |
| 3 | **Rule 2A names the cities "Bombay, Calcutta, Delhi or Madras"** (one-half of salary) and "any other place" at two-fifth. How the current names (Mumbai, Kolkata, Chennai) map is the CA's call; the rule text itself has not been renamed (RULES p.3) | **A** | Q8 |
| 4 | **Section 16(ii) speaks of an assessee "in receipt of a salary from the Government"** (ACT p.86). PSU is not named, while VAL rules 57 and 58 include PSU. The limit in the text is the lesser of one-fifth of salary (exclusive of allowances and perquisites) and ₹5,000; the **"allowance received" third limb in the pack's draft is not in the text** | **A**, **T** | Q19, Q6 |
| 5 | **Some s.10(14) allowances survive the new regime, but VAL zeroes both groups.** s.115BAC(2)(i) disallows s.10(14) allowances "other than those as may be prescribed for this purpose" (ACT p.446), and rule 2BB(3) (RULES p.12) prescribes them: under s.115BAC(1A) only rule 2BB(1)(a) to (c) (travel on tour or transfer, daily charges, conveyance for duty) and serial No. 11 of the table (transport allowance for blind, deaf-and-dumb or orthopaedically handicapped employees) remain exempt. VAL rules 166 and 167 (p.13) set both 10(14)(i) and (ii) to zero under the new regime, **but VAL rule 148 (p.12) allows the transport allowance under 10(14)(ii) up to ₹38,400** (consistent with the rule 2BB serial No. 11 survivor). So VAL is **internally inconsistent** as well as narrower than the Act and Rules. In the Rules text I extracted, the "extent" cell for serial 11 shows no amount, so ₹38,400 is not confirmed from the Rules; the CA should read that table page visually. Raise it under R4 and do not activate the return mapping until it is resolved | **A**, **T** | Q2, Q11 |
| 6 | **s.288B exists and B-08 omitted it.** s.288A rounds total income to the nearest ₹10; s.288B rounds "any amount payable, and the amount of refund due" to the nearest ₹10; in both, paise are ignored first (ACT pp.1062 to 1063). This is the later regime and total-income milestone, not the salary head | **A** | Q13 |
| 7 | **Landlord PAN is an evidence rule to the employer, not a condition of the exemption.** Rule 26C(2), table item 1 (RULES p.336): for house rent allowance, the employee furnishes the landlord's name, address and PAN "where the aggregate rent paid during the previous year exceeds rupees one lakh", in Form 12BB, for the employer's TDS estimate. No circular is needed for the threshold | **A** | Q9 |
| 8 | **Notification 133/2025 is read, and the commencement distinction is confirmed.** Rule 3C: prescribed Salaries income ₹4 lakh for s.17(2)(iii)(c). Rule 3D: prescribed gross total income ₹8 lakh for clause (vi) of the proviso to s.17(2). In force on publication, 18 August 2025 (N133 p.1; RULES pp.38 to 39 "w.e.f. 18-8-2025"). The Act's own change to "such amount as may be prescribed" starts 1 April 2026 (FA25 cl. 9, p.20), and ACT footnotes 54 and 55 (p.88) record the replaced words "fifty thousand rupees" and "two lakh rupees". So for FY 2025-26 the old amounts remain on the Act's face | **A** | Q5, Q18 |

Other new facts: (a) the old-regime ₹50,000 is in the s.16(ia) text itself (ACT p.86), so B-03 is not needed for the amount; (b) TLA25 also amends
s.10 (new clauses (12AA), (12AB) for Unified Pension Scheme payments, and (23FE)) and s.80CCD (new (3A), (6)), all from 1 April 2025; **scope check:
UPS is not in the salary scope table and should be recorded as unsupported or deferred** (TLA25 pp.2 to 3).

## 3. Summary

| Q | Subject | Proposed answer (unapproved) | Best evidence | Status vs pack |
| --- | --- | --- | --- | --- |
| Q1 | Retrieval route | Owner downloads manually; nothing automated beyond e-Gazette GETs | D | Route in use matches Option C/D; CA still signs |
| Q2 | s.115BAC(2) | Keep list as release data; copy from s.115BAC(2)(i) and rule 2BB(3) | **A** | Text held; utility inconsistent (2.5) |
| Q3 | One standard deduction | One deduction at the head level; warn on overlap | **A**, D | Supported by text |
| Q4 | Standard deduction | ₹50,000 old, ₹75,000 new; cap base is the CA's reading of "the amount of the salary" | **A** | Amounts confirmed; base still open |
| Q5 | Perquisite clauses, limits | 17(2)(iv) only; limits as per the replaced words for AY 2026-27 | **A** | Confirmed |
| Q6 | "Salary" for rule 2A, s.16(ii) | Basic + DA if terms so provide + contractual fixed-% turnover commission; s.16(ii) base decided separately | **A**, **E** | Pack partly right (2.2) |
| Q7 | HRA restriction | Accept period-based HRA | **A**, D | Text supports the period basis |
| Q8 | Rule 2A percentages, cities | One-half / two-fifth / one-tenth; list as written in the rule | **A** | Cities need a mapping decision |
| Q9 | Landlord PAN | Warn, never block | **A**, **E**, D | Threshold sourced; circular not archived |
| Q10 | Tax on employment | Deduct as paid; warn and review above ₹2,500 | **A** (text), **E** (ceiling) | Constitution not archived |
| Q11 | s.10(14) / rule 2BB | Keep deferred and blocking as scope | **A**, **T**, D | Act-versus-utility point (2.5) |
| Q12 | Final-return regime | Reuse `REGIME_PREFERENCE` with explicit confirmation | **A** | Text confirmed |
| Q13 | Rounding | None inside the salary head; ss.288A and 288B later | **A** | B-08 should add s.288B |
| Q14 | Form 16 tolerance | Compare at the precision the source carries; no invented tolerance | D | Refined from the pack |
| Q15 | Release structure, reviewer | One release; reviewer named by the CA | D | — |
| Q16 | Supported scope | Approve the revised table; add UPS as unsupported | D, **A** | UPS added |
| Q17 | HRA across employments | Option A(i): aggregate at taxpayer level | **A**, D | Text points to aggregation |
| Q18 | s.17(2) limits | Pre-amendment thresholds for AY 2026-27 | **A** | Confirmed (2.8) |
| Q19 | EA eligibility | Government only on the text; raise the utility difference | **A**, **T** | See 2.4 |
| Q20 | HRA without rent | Exemption nil, HRA taxable, warn | **A**, D | Statute says so |

## 4. Question by question

### Q1 — Retrieval route for the missing sources (**D**)
- **Question (from the pack).** By what permitted route are B-01 to B-09 to be obtained, and may `fetch_official_sources.py` be run unchanged or the documents be downloaded manually from an official host?
- **Proposed.** Option D in `Q1_RETRIEVAL_DECISION_DRAFT.md`: manual download by a named owner; the script is not run; an HTTP 403 is final for automated access.
- **What happened.** The owner downloaded the Act, the Rules and Notification 133/2025 in a browser from the CBDT host. The assistant fetched Finance (No. 2) Act 2024, Notification 31/2023 and the Taxation Laws (Amendment) Act 2025 from the e-Gazette (one GET each, identifying user agent) and obtained HTTP 403 and 504 from the CBDT and India Code hosts (`ACQUISITION_LOG_2026-11-24.md`). This is the manual-by-owner route in practice.
- **CA action.** Sign the Q1 decision draft, which regularises what was done; name the owner and the second identity checker.

### Q2 — What s.115BAC(2) disallows
- **Question.** What exactly does section 115BAC(2) disallow for AY 2026-27, and what are its exceptions (especially within s.10(14))?
- **Proposed.** Keep the disallowed list as release data copied from the enacted text, never as code.
- **Evidence.** **A** ACT p.446, s.115BAC(2)(i): total income is computed without any exemption or deduction under s.10 clause (5), clause (13A), clause (14) "(other than those as may be prescribed for this purpose)", clause (17) or clause (32); s.10AA; clause (ii) or (iii) of s.16; s.24(b) for the s.23(2) property; named depreciation and other business items; and Chapter VI-A other than s.80CCD(2), s.80CCH(2) and s.80JJAA. Clause (iv) denies allowances or perquisites "provided under any other law". **A** RULES p.12, rule 2BB(3): the prescribed s.10(14) exceptions are rule 2BB(1)(a) to (c) and serial No. 11 of the rule 2BB(2) table. **A** s.115BAC is amended by FA25 cl. 25 (clause (iii), "or after" omitted) and FA2 cl. 37 only in sub-section (1A); sub-section (2) is unchanged by either. **T** VAL rules 163 to 171 (p.13) set the corresponding fields to zero under the new regime, except rule 148 (p.12), which allows the transport allowance up to ₹38,400 (see 2.5).
- **CA action.** Confirm the list; read the rule 2BB(2) table row for serial No. 11 visually (the extracted text shows no amount); settle 2.5.

### Q3 — Aggregate standard deduction and overlapping employments
- **Question.** Is one standard deduction applied to the aggregate of the year's salary across employers? How are overlapping (concurrent) employments treated?
- **Proposed.** One deduction on the aggregate; sequential and overlapping periods as separate employer records; overlap reported as a warning; warn when Form 16 deductions sum above the maximum.
- **Evidence.** **A** ACT p.86, s.16: "The income chargeable under the head 'Salaries' shall be computed after making the following deductions", and clause (ia) is "a deduction of fifty thousand rupees or the amount of the salary, whichever is less". The deduction is made in computing the head, not per employer. **A** ACT p.87, s.17(2)(iii)(c) speaks of Salaries income "whether due from, or paid or allowed by, one or more employers", showing the Act aggregates across employers. **T** VAL pp.10 and 16 cap one return field at ₹50,000 (old) and ₹75,000 (new).
- **Open (D).** Overlap handling is design; the Act has no overlap rule.

### Q4 — Standard deduction amounts and base of the cap
- **Question.** What are the standard-deduction amounts for both regimes in AY 2026-27, and against what is the cap tested: s.17(1) salary only, salary including perquisites and profits in lieu, salary after exemptions, or after the other s.16 deductions?
- **Proposed.** ₹50,000 (old), ₹75,000 (new); test the cap against salary after exemptions and before the other s.16 deductions.
- **Evidence.** **A** ₹50,000: ACT p.86, s.16(ia). **A** ₹75,000: FA2 cl. 10 (p.21) inserted the s.16(ia) proviso from 1 April 2025 for tax computed under s.115BAC(1A) clause (ii); TLA25 s.3 (p.2) added "or clause (iii)" so that AY 2026-27 is covered (see 2.1). **T** VAL pp.10 and 16 agree. **A** the cap compares with "the amount of the salary" and s.17(1) says "salary" includes wages, pension, gratuity, fees, commissions, perquisites or profits in lieu, advance of salary and similar (ACT p.87). The text does not say "after exemptions".
- **Open.** The base of the cap is the CA's reading of "the amount of the salary". My earlier note that VAL rules 59 to 62 (p.8) show the form's order (gross salary, less exempt allowances, less s.16 deductions) describes the form only, not the cap's base.

### Q5 — Perquisite clauses and prescribed limits
- **Question.** Is `17(2)(iv)` the clause for an obligation of the employee discharged by the employer, and `17(2)(vi)` for specified securities? Which notification prescribes the two amounts that became "as may be prescribed" from 1 April 2026, and what changed in rule 3?
- **Proposed.** Only 17(2)(iv) with an evidenced amount is supported; all other perquisites are deferred and block (D-01). The two prescribed limits belong to the following year (D-02).
- **Evidence.** **A** ACT p.87: s.17(2)(iii)(c) (benefit or amenity, employees outside (a) and (b)), (iv) sums paid by the employer for an obligation of the assessee, (v) assurance and annuity premiums, (vi) specified securities and sweat equity, (vii) excess employer contributions over ₹7.5 lakh, (viia) accretion, (viii) prescribed fringe benefits. So the pack's letters are right. **A** the prescribing notification is N133 (rule 3C, ₹4 lakh Salaries income, for (iii)(c); rule 3D, ₹8 lakh gross total income, for clause (vi) of the proviso); the Act's own words change from 1 April 2026 (FA25 cl. 9, p.20; ACT footnotes 54 and 55, p.88). **A** RULES p.31 holds rule 3 (valuation); I did not read its sub-rules line by line, and "what changed in rule 3" beyond 3C and 3D is not answered here.
- **CA action.** Confirm the letters; decide whether any rule 3 amendment affects AY 2026-27 valuation.

### Q6 — "Salary" for rule 2A and s.16(ii)
- **Question.** For rule 2A, is "salary" basic plus dearness allowance forming part of retirement benefits plus commission on turnover? For s.16(ii), is "salary exclusive of any allowance, benefit or other perquisite" equal to basic salary?
- **Proposed (rule 2A).** Basic or qualifying fixed salary, plus dearness allowance **if the terms of employment so provide**, plus **commission fixed by the employment contract as a percentage of turnover** (*Gestetner*, grade E). Exclude all other allowances and perquisites, and any incentive, discretionary bonus or non-turnover commission. Capture the contractual basis, not the label "commission". The pack's "DA forming part of retirement benefits" wording should be replaced.
- **Proposed (s.16(ii)).** A separate decision from rule 2A. The statutory base is "his salary (exclusive of any allowance, benefit or other perquisite)". Do not simply equate it with "basic salary only" without reviewing the remuneration terms. The Act text gives the lesser of one-fifth of that salary and ₹5,000; the pack's third limb (allowance received) comes from Department guidance (grade E) and is not in the text. The CA should say whether it is implemented.
- **Evidence.** **A** RULES p.3, rule 2A Explanation (i); ACT p.1100, Fourth Schedule Part A rule 2(h); ACT p.86, s.16(ii). **E** *Gestetner Duplicators (P.) Ltd. v. CIT* (1979) 117 ITR 1 (SC) and the Department's "Income from Salary" guidance describe turnover commission as part of the rule 2A base; I confirmed the holding only from public case-report summaries.
- **CA action.** Approve the two bases, and obtain the judgment and guidance for the archive.

### Q7 — HRA restriction for the first release (**A**, D)
- **Question.** Is period-based HRA acceptable: one residence per employment, occupancy period equal to the employment period, months derived from dates (no mandatory 12), tenant not owner; with part-year within a longer employment, sequential and concurrent residences deferred?
- **Proposed.** Accept the period-based restriction.
- **Evidence.** **A** RULES p.3, rule 2A: "relevant period" is "the period during which the said accommodation was occupied by the assessee during the previous year", so months come from the occupancy dates and 12 is not required. **A** limb (b) is rent "actually incurred by the assessee", and ACT p.38, s.10(13A) Explanation excludes owned accommodation and no actual rent (tenant, not owner).
- **Open (D).** Which patterns to support first is a scope choice; unsupported patterns block, which is the safe direction. **Difference to decide:** the pack defers part-year occupancy within a longer employment, while the refined draft would support it where dates and amounts are established (SAL-C23 already computes a six-month case). Supporting it needs its own fixtures and a CA decision; keep sequential and concurrent residences deferred either way, and do not default occupancy dates from employment dates.

### Q8 — Rule 2A parameters and metro list
- **Question.** What are the percentages (50% metro, 40% other, 10% of salary) and the exact list of metro cities for AY 2026-27?
- **Proposed.** One-half of salary for the named cities, two-fifth elsewhere, rent paid in excess of one-tenth of salary; cities **as written in the rule**; mapping to current names by the CA.
- **Evidence.** **A** RULES p.3, rule 2A: limb (b) rent exceeds one-tenth of salary due for the relevant period; limb (c)(i) accommodation at "Bombay, Calcutta, Delhi or Madras", one-half of salary due for the relevant period; (c)(ii) any other place, two-fifth; the least of (a) actual allowance received, (b), (c) applies. Limb (d) is omitted.
- **CA action.** State whether the current names map to the four listed. Framework note (R3): any different list in the Income-tax Rules 2026 belongs to Tax Year 2026-27 and must not be read back.

### Q9 — Landlord PAN
- **Question.** At what annual rent is a landlord PAN required, and does its absence block or only warn?
- **Proposed.** Warn (`LANDLORD_PAN_MISSING`); never block.
- **Evidence.** **A** RULES p.336, rule 26C(2), table item 1: landlord name, address and PAN where the aggregate rent paid during the previous year exceeds ₹1,00,000, furnished to the employer in Form 12BB. It is an evidence duty towards the employer's TDS, and s.10(13A) and rule 2A do not condition the exemption on it. **T** VAL contains no landlord-PAN rule (a search finds none).
- **E** CBDT Circular No. 8/2013 (10 October 2013), as I recall and as the refined draft states, lets an employee furnish a declaration of the landlord's name and address where the landlord has no PAN. Not archived; the CA should obtain it.
- **CA action.** Confirm that a warning, not a block, is the intended consequence (D), and approve the declaration workflow once the circular is read.

### Q10 — Tax on employment
- **Question.** Is there a ceiling (article 276) the engine should apply, and is "paid by the assessee during the year" the test even when the employer deducts it?
- **Proposed.** Deduct the amount recorded as paid; **warn above ₹2,500**; add a hard cap only if the CA says so.
- **Evidence.** **A** ACT p.86, s.16(iii): "a deduction of any sum paid by the assessee on account of a tax on employment within the meaning of clause (2) of article 276 of the Constitution, leviable by or under any law". The text has no amount of its own. **M** My recollection is that article 276(2) limits such tax to ₹2,500 a year per person; the Constitution is not in the archive. **T** VAL p.13, rule 168: zero under the new regime (and s.115BAC(2)(i) excludes s.16(iii)).
- **E** Department guidance, as the refined draft reports it, treats an employer-paid tax on employment (paid from the employer's own funds without recovery) as a perquisite with a matching s.16(iii) deduction. Not archived; I have not verified it, and it is not adopted here.
- **Handling.** Employee-deducted amounts are recorded as paid by the employee. If reported payments for a person exceed ₹2,500 in aggregate, warn and require review (the State and local levy and payment facts decide); do not silently cap or accept the excess. Not available under the new regime.
- **CA action.** Confirm the ceiling from the Constitution (to be added to the archive before it becomes a production parameter), the employer-paid treatment, and multi-State cases.

### Q11 — Section 10(14) and rule 2BB
- **Question.** Do all allowance claims stay deferred and blocking, including those that remain available under the new regime?
- **Proposed.** Keep every allowance claim deferred and blocking; record the new-regime survivors in the scope table as deferred.
- **Evidence.** **A** ACT p.38, s.10(14)(i) and (ii) (prescribed allowances, with a proviso for special-duty personal allowances); RULES p.7, rule 2BB(1)(a) to (f) and the (2) table; RULES p.12, rule 2BB(3) (new-regime survivors, see 2.5). **T** VAL rules 166 and 167 set 10(14)(i) and (ii) to zero under the new regime, while rule 148 allows the transport allowance up to ₹38,400, so the utility contradicts itself (2.5).
- **CA action.** Confirm deferral as a scope choice, and raise the Act-versus-utility difference (R4).

### Q12 — Final-return regime
- **Question.** Is the existing `REGIME_PREFERENCE` election the taxpayer's final-return regime for salary computation, and how is an opt-out of the default new regime recorded?
- **Proposed.** Yes, with an explicit "final return" confirmation before a statutory run; the employer's TDS regime is evidence only.
- **Evidence.** **A** ACT p.445, s.115BAC(1A): the new-regime tables apply to a person "other than a person who has exercised an option under sub-section (6)", so the new regime is the default. **A** ACT p.446, s.115BAC(6): the opt-out, for a person without business income, is exercised "along with the return of income to be furnished under sub-section (1) of section 139 for such assessment year". **A** RULES p.317, rule 21AGA is headed "Exercise of option under sub-section (6) of section 115BAC"; I did not read its sub-rules.
- **CA action.** Confirm; read rule 21AGA for the manner of the option.

### Q13 — Rounding
- **Question.** Does any statutory rounding apply inside the salary head, with rounding of total income (s.288A) left to the later milestone?
- **Proposed.** No rounding inside the salary head. Later milestone: s.288A for total income and **s.288B for amounts payable and refunds** (2.6).
- **Evidence.** **A** ACT p.1062, s.288A: total income rounded to the nearest ₹10, paise ignored first, last figure five or more rounds up. **A** ACT p.1063, s.288B: the same rule for "any amount payable, and the amount of refund due". Neither applies to the salary head.
- **CA action.** Confirm; ask for B-08 to list s.288B.

### Q14 — Reconciliation tolerance (**D**)
- **Question.** Compare Form 16 with computed values to the exact paise or with a tolerance, and which differences warn?
- **Proposed.** No statutory tolerance is invented. Keep the exact TaxSuite value, and compare at the precision the Form 16 field actually carries: whole rupees where the source has whole rupees (and label a pure display or rounding difference as such), paise where it has paise. Never manufacture paise the source lacks. Report every difference with its provenance. **Never alter a confirmed fact or a computed amount to force agreement with Form 16.** This refines the pack's "exact paise" draft.
- **Evidence.** No statute applies. No Form 16 sample is held (B-09).

### Q15 — Release structure and reviewers (**D**)
- **Question.** One salary release (`SALARY-RL-001`) or several? Who signs as `CA_REVIEWER` with scope `RELEASE`?
- **Proposed.** One release; corrections issue as a new release each time (R7).
- **Evidence.** `docs/WAVE2_RULE_RELEASES.md`. **The reviewer's identity is the CA's alone to state; I have suggested no one.**

### Q16 — Supported scope (**D**)
- **Question.** Is the revised classification of every component approved (IN, RESTRICTED, DEFERRED, UNSUPPORTED, TRACKED), with only items that could change the salary figure blocking it?
- **Proposed.** Approve the revised `SALARY_SUPPORTED_SCOPE.md`, and **add the Unified Pension Scheme as unsupported or deferred** (TLA25 s.2 adds s.10(12AA) and (12AB); s.4 adds s.80CCD(3A) and (6)).
- **Principles (from the refined draft, for row-by-row approval).** IN and RESTRICTED components compute only with approved sources, required facts and tests. DEFERRED or UNSUPPORTED items block the salary figure only where they could change it and no approved safe treatment exists. Taxable-but-non-deductible allowances stay taxable and do not block. Other-head items (family pension, which is income from other sources) route to their schedule. Downstream relief such as s.89 is a separate feature. Ordinary periodic employer pension, salary arrears and advance salary stay in the head; complex commutation, exemption and relief stay deferred. Keep a separate case-level ITR-1 eligibility check (business income, non-resident or RNOR status) so these are not mislabelled as salary-component errors, and keep currency conversion and tax-equalisation separate from residential status. The CA signs the whole `SALARY_SUPPORTED_SCOPE.md`, not the principles.
- **Evidence.** Scope table. **A** N31 sets ₹25,00,000 as the s.10(10AA)(ii) limit, deemed in force from 1 April 2023, and ACT p.35, s.10(10AA)(ii) makes the exemption "subject to such limit as the Central Government may, by notification … specify". Leave encashment stays deferred; this is the number a future release would cite.

### Q17 — HRA across overlapping employments
- **Question.** For overlapping or concurrent employments, is HRA computed once per residence-occupation period at taxpayer level (aggregate HRA received, aggregate rule 2A salary, rent counted once)? What applies when only one concurrent employer pays HRA? May sequential residences be computed as separate calculation periods?
- **Proposed.** Option A: aggregate; sub-option (i), aggregate the salary of all concurrent employments; sequential residences deferred (D-09b, D-09c).
- **Evidence.** **A** RULES p.3, rule 2A: every limb is stated at the level of the *assessee*: the allowance "received by the assessee", rent "actually incurred by the assessee", and "salary due to the assessee in respect of the relevant period", with no reference to a particular employer. That supports aggregating HRA received, aggregating salary (option (i), 670000.00 for SAL-C19) and counting rent once. The "relevant period" is the occupancy period, which makes a calculation per residence-period natural, but the rule is silent on how a part-year salary is apportioned.
- **CA action.** Confirm option (i); decide whether to admit sequential residences.

### Q18 — Notification 133/2025 and the section 17(2) limits
- **Question.** Do the pre-amendment thresholds in section 17(2) remain the AY 2026-27 treatment, with Notification 133/2025 (rules 3C and 3D) relevant from the following tax year?
- **Proposed.** Yes: retain the replaced words ("fifty thousand rupees", "two lakh rupees") for AY 2026-27.
- **Evidence.** **A** FA25 cl. 9 (p.20): both substitutions "with effect from the 1st April, 2026". **A** ACT p.88 footnotes 54 and 55 record the same substitutions "w.e.f. 1-4-2026". **A** N133 p.1: rules 3C and 3D in force on publication, 18 August 2025, which only prescribes what the substituted Act words will refer to. **A** FA25 s.1(2)(a) (p.1) brings sections 2 to 91 into force on 1 April 2025, but the clause's own date governs.
- **Open.** The inference that FY 2025-26 income is untouched is for the CA to confirm.

### Q19 — Entertainment allowance and PSU employees
- **Question.** Is a PSU employee eligible under the statutory wording of section 16(ii), given that the ITR-1 validation rules 57 and 58 recognise Central Government, State Government and PSU employees?
- **Proposed.** On the text, **no**: s.16(ii) names an assessee "in receipt of a salary from the Government". Keep Central and State Government; raise the utility difference (R4) rather than reconcile it.
- **Evidence.** **A** ACT p.86, s.16(ii): an entertainment allowance "specifically granted by an employer to the assessee who is in receipt of a salary from the Government", a sum equal to one-fifth of salary (exclusive of any allowance, benefit or other perquisite) or ₹5,000, whichever is less. **T** VAL rule 57 (p.7) and rule 58 (p.8) include PSU; rule 163 (p.13) zeroes it under the new regime. SAL-C26 moves by ₹5,000 if PSU is eligible.
- **CA action.** Decide whether "Government" includes a PSU employer (the Act does not define it in this clause), and record whether the Act and the utility agree.

### Q20 — HRA without actual rent
- **Question.** Confirm that, where no rent is paid or the taxpayer owns the residence, the exemption is nil, the full HRA is taxable, a warning is raised and the salary is not blocked, with a review warning where employer evidence conflicts.
- **Proposed.** Confirm as drafted.
- **Evidence.** **A** ACT p.38, s.10(13A) Explanation: "nothing contained in this clause shall apply in a case where (a) the residential accommodation occupied by the assessee is owned by him; or (b) the assessee has not actually incurred expenditure on payment of rent". So no exemption arises and the HRA is taxable. Warn versus block is a design choice (D); SAL-C21 and SAL-C22 compute under the proposal.

## 5. What closes each gap

| Source | Status after 24 November 2026 | Questions it serves |
| --- | --- | --- |
| B-01 Income-tax Act, 1961 | **Held** as a CBDT consolidation (FA 2026 edition), pending identity confirmation and a CA cut-off. Gazette Acts for 2024 and 2025 held | Q2 to Q4, Q6 to Q13, Q19, Q20 |
| B-02 Finance (No. 2) Act 2024 | **Held** (e-Gazette) | Q4 |
| B-03 earlier Finance Acts | **Not needed for the amounts** (the ₹50,000 is in the s.16(ia) text); history only | Q4 |
| B-04 Notification 133/2025 | **Held** (owner download), read | Q5, Q18 |
| B-05 Income-tax Rules, 1962 | **Held** as a CBDT consolidation (stamp 2026-04-01), pending confirmation; rules 2A, 2B, 2BB, 3, 3C, 3D, 26C, 21AGA located | Q5 to Q9, Q11, Q17, Q20 |
| B-06 CBDT circulars | **Largely replaced by rule 26C** for the landlord PAN; any circular on turnover commission (Q6) is not held | Q6, Q9 |
| B-07 Notification 31/2023 | **Held** (e-Gazette) | Q16 |
| B-08 s.288A, s.288B | **Held** in the Act; add s.288B to the register | Q13 |
| B-09 Form 16 samples and format | **Not held.** Rule 31 sits in the Rules file but was not read; samples still need the firm | Q14 |
| Constitution art. 276 | **Not held** | Q10 |
| TLA25 (Act 29 of 2025) | **Held** (e-Gazette), identity read | Q4, Q16 |

After the CA confirms each reading and a named person confirms identity, a statement may move from `DRAFTER_UNVERIFIED` to `VERIFIED_ARCHIVED`.

## 6. External authorities to add to the archive (grade E)

None of these is held. Each should be obtained from an authoritative publisher, hashed and identity-checked like any other source before it is relied on.

| Authority | Used for | Status |
| --- | --- | --- |
| Constitution of India, article 276(2) | ₹2,500 ceiling on tax on professions and employments (Q10) | Not held |
| *Gestetner Duplicators (P.) Ltd. v. CIT* (1979) 117 ITR 1 (SC) | Turnover commission within rule 2(h) "salary" (Q6) | Not held; holding checked against public case-report summaries only; pinpoint pages not checked |
| CBDT Circular No. 8/2013, 10 October 2013 | Landlord-PAN declaration (Q9) | Not held; cited from the refined draft and my recollection |
| Income Tax Department guidance ("Income from Salary", "Employees — Benefits allowable") | Administrative reading of entertainment allowance (third limb), employer-paid professional tax, HRA salary base (Q6, Q10) | Not held; guidance is not a substitute for the Act and Rules |
| Gazette copy of the 1962 Rules amendment chain | Confirms the CBDT consolidation, rule 3 amendments (Q5) | Not held |

## 7. Source identity and confirmation checklist

Before any source is used as release evidence:
1. Recompute its SHA-256 and compare it with the recorded hash.
2. Visually check title, number, date, Gazette ID or edition, and the relevant page content (the text layer of some files is doubled or drops table cells; for example rule 2BB serial No. 11).
3. For the Act consolidation "as amended by Finance Act, 2026", inspect the italic and bracketed amendments on every relevant page and map each to its effective date.
4. A named person records identity confirmation.
5. The CA records provision-by-provision applicability.
6. Only then change the source state. A hash or an official-website download is not CA approval.

## 8. Formal approval record — intentionally blank

This sheet records no decision. The CA completes each decision in `SALARY_CA_DECISION_REGISTER.md`; the table below is a reminder of the fields, left empty on purpose.

| Field | Entry |
| --- | --- |
| Reviewing CA name / membership identifier | |
| Reviewer role / approval scope | |
| Decisions approved (Q numbers) | |
| Decisions rejected or modified (Q numbers) | |
| Source identity checker | |
| Source applicability approval date | |
| Golden cases approved | |
| Supported-scope version approved | |
| Rule-release approval reference | |
| Signature / approval evidence reference | |
| Date | |

**Implementation gate:** Phase 9B must not start because this sheet is complete. Source identity checks, source-to-rule applicability decisions, a CA-approved specification, independently checked golden cases and a release approval must all be recorded under the project's controls. The return adapter stays blocked until the exact ITR-1 schema, validation and utility bundle is archived and approved.
