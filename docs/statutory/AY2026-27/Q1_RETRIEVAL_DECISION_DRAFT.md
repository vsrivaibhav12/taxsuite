# Q1 — Retrieval route for missing legal sources: decision draft for signature

Status: **DRAFT FOR CA SIGNATURE. UNDECIDED.** Prepared 23 November 2026. No decision, approver identity or date has been entered, and
Q1 stays `OPEN` in `SALARY_CA_DECISION_REGISTER.md` until an actual CA decision is recorded by the CA. Nothing in this document
authorises any retrieval. The "proposed controlled approach" is a drafter's recommendation, not a decision.

Related: `SOURCE_ACQUISITION_READINESS.md` (script assessment, B-01 to B-09), `SOURCE_RETRIEVAL_REMEDIATION_SPEC.md` (tool change
proposal), `SOURCE_ACQUISITION_RECORDS.md` (B-01, B-02, B-04, B-05, B-06 records).

## 1. The decision needed

By what permitted route may the owner obtain the missing statutory sources (B-01, B-02, B-04, B-05, B-06; B-03, B-07 and B-09
later) so that they can be archived with hash, timestamps and an identity check, and may the existing script be used for any of it?

## 2. Facts the CA should have in front of them

- Archived and verified today: Finance Act 2025 (e-Gazette, hash recorded) and Notification 45/2026.
- The script `knowledge-base/tools/fetch_official_sources.py` (read, never run): GET only; no credentials; identifying user agent;
  no circumvention behaviour; retries any failure up to 3 attempts including HTTP 403; follows redirects to any host; selects by
  category not id; records UTC only and not the final URL; its `robots.txt` claim is not implemented.
- The only 1961 Act URL configured is the edition amended by **Finance Act 2026**: not a stand-alone AY 2026-27 edition. Stage 0A
  corrected the blanket exclusion: FA 2026 s.2/Part I-A is an AY 2026-27 annual-rate source, while clauses 4–34 amend the 1961 Act
  with clause-specific applicability. Any download still needs a CA provision cut-off before it supports AY 2026-27 rules. That host
  returned HTTP 403 on 2026-11-15 and 2026-11-21 (script runs, per the recorded logs).
- B-04 has been identified from the owner brief as Notification No. 133/2025, G.S.R. 555(E), 18 August 2025, but its bytes, identity
  and commencement are unconfirmed. B-06 cannot be fetched by any route until the circular numbers are supplied.
- A manual retry on 2026-11-21 used a browser-style user agent, which is not the script's behaviour.

## 3. Options

| | Option A: run the script unchanged | Option B: run a remediated script | Option C: manual download by the owner | Option D (proposed): controlled sequence combining C now and B later |
| --- | --- | --- | --- | --- |
| What happens | An authorised workstation runs the script as is | The script is first changed per the remediation specification, reviewed, then run for named ids only | The owner opens each named document on an official host in an ordinary browser session, saves it, and records hash, IST timestamp and identity check by hand | C for B-01, B-02 and B-05 (and B-04/B-06 once identified); B only after the remediation is approved, reviewed and an approval file exists |
| Fetches wanted documents? | Adds only the **wrong-edition** 1961 Act file (if not blocked); the other missing documents have no configured URL | Only those with a reviewed URL; cannot find unlisted documents | Yes, any official document the owner can open | Yes, with the strongest controls |
| Main risks | Later-edition file becomes the apparent B-01 source without a CA cut-off; redirects to unlisted hosts followed; 403 retried and any proxy/`.netrc` honoured; no final URL, no IST time; log overwritten; fetches Track B/dual-track sources that need clause-level applicability control; false `robots.txt` claim | Needs development, review and testing before use; delays acquisition; still cannot overcome a 403 | Human error in hash/identity recording; inconsistent evidence; a browser-style session could be mistaken for circumvention if the host blocks automated access (a person using a browser normally is not circumvention, but the CA should say so) | Slower than A; relies on people for the first acquisitions |
| Reproducibility of evidence | Weak | Strong | Medium (depends on the record template) | Strong after remediation; medium before |
| Compatible with R11 and R14? | Not an issue (read-only archiving), but needs the approval and tool-scope record | Yes | Yes | Yes |

## 4. Proposed controlled approach (Option D) — for the CA to accept, amend or reject

1. **Nothing automated now.** The unchanged script is not run (Option A is not recommended). A block (HTTP 403, CAPTCHA, consent,
   sign-in) is final for automated access. No header, proxy or timing change is used to avoid a block.
2. **Manual retrieval by a named owner**, in a normal browser session on the official host only, for B-01, B-02 and B-05 now, and
   for B-04 and B-06 only after the CA supplies the instrument numbers and dates. The permitted hosts the CA is asked to confirm:
   `www.incometaxindia.gov.in`, `www.incometax.gov.in`, `egazette.gov.in`, and optionally `www.indiacode.nic.in`. No third-party,
   mirror, commentary or commercial host is a source (as with the rejected High Court mirror).
3. **Each acquisition uses the record form** in `SOURCE_ACQUISITION_RECORDS.md`: bytes stored immutably (hash in the file name, never
   overwriting), SHA-256, final URL, UTC and Asia/Kolkata timestamps, size, identity read from the bytes and confirmed by a second
   named person where possible, and a reviewed manifest entry. A person, not a script, makes the entry.
4. **Edition control for B-01.** The Finance Act 2026 edition is not used as sole authority. The CA states which edition and
   amended-up-to date a file reflects and rules per provision (cut-off in the B-01 record).
5. **Remediated tool later.** The retrieval-tool change in the remediation specification is approved separately; until then the
   script stays as is, unused. Any future automated run happens only with an approval file naming the ids and hosts.
6. **Evidence of the block.** Where automated access was blocked, that fact stays in the record; the manual download does not
   erase it.
7. **No legal content is promoted by acquisition alone.** `VERIFIED_ARCHIVED` requires the CA confirmation of provisions (R2, R4).

## 5. Questions the CA is asked to answer (tick or write; the drafter has not answered any)

| # | Question | Answer (CA) |
| --- | --- | --- |
| 1 | May the unchanged script be run on an authorised workstation for any source? | ☐ Yes  ☐ No  ☐ Only: ________ |
| 2 | Is manual browser download by the owner from an official host an acceptable route for B-01, B-02, B-05? | ☐ Yes  ☐ No |
| 3 | If automated access returns HTTP 403, is the block final for automated retrieval, with manual download by an authorised person the only alternative? | ☐ Yes  ☐ No |
| 4 | Which hosts are "clearly official"? | ☐ incometaxindia.gov.in  ☐ incometax.gov.in  ☐ egazette.gov.in  ☐ indiacode.nic.in  ☐ other: ______ |
| 5 | Is use of a corporate proxy acceptable? | ☐ Yes  ☐ No |
| 6 | `robots.txt` correction: ☐ remove the claim (recommended) ☐ implement a check | ______ |
| 7 | Who is the named owner for acquisition, and who is the second identity checker? | ______ / ______ |
| 8 | Who supplies the notification numbers for B-04 and the circular numbers for B-06? | ______ |
| 9 | Is the remediation specification to proceed to implementation as a separate increment? | ☐ Yes  ☐ No  ☐ With changes: ______ |

## 6. Consequence of each outcome (for information)
- **Option A approved:** the owner may run the script; the result still leaves B-01 open (wrong edition) and B-02, B-04, B-05, B-06 untouched.
- **Option B approved:** a separate build increment, then a first run limited to approved ids; slower, strongest evidence.
- **Option C approved:** acquisition can begin as soon as the CA identifies B-04/B-06 instruments; evidence quality depends on the record form.
- **Option D approved:** as C now, B later.
- **No decision:** Phase 9B cannot start; no rule, release or statutory fixture can be written.

## 7. Signature block — to be completed by the CA only

- **Decision (option chosen and any amendments):** ________________________________________
- **Conditions:** ________________________________________
- **Decided by (name / membership or ID):** ______________________
- **Date and time (IST):** ______________________
- **Signature:** ______________________
- **Recorded in `SALARY_CA_DECISION_REGISTER.md` by (name / date):** ______________________
- **Register status after recording:** (leave `OPEN` until this block is signed)

*Drafting note: no field above has been filled by the drafter; this document does not record a decision.*
