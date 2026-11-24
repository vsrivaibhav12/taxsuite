# Source acquisition log — 24 November 2026

Status: **MOSTLY COMPLETE.** Seven sources are held as `RETRIEVED_PENDING_IDENTITY_CONFIRMATION`: three retrieved by the assistant from the e-Gazette (B-02, B-07 and the Taxation Laws (Amendment) Act 2025) and four supplied by the owner (Notification 133/2025, the Income-tax Rules 1962, the Income-tax Act 1961, as downloads from the CBDT host). The assistant's own attempts at the CBDT host (HTTP 403) and India Code (HTTP 504) failed, which is why the owner downloaded them.
Nothing here is `VERIFIED_ARCHIVED`, no blocker B-01 to B-09 is closed, and no legal verification label anywhere was changed (the salary baseline
`c587e2f` stays frozen). Machine-readable record: `knowledge-base/10_Source_Register/retrieval_2026-11-24.json`.

## What was done and how

- Instruction: the owner asked in chat to "bring the act, rules, and everything else needed". Q1 (the CA's retrieval-route decision) is still
  formally open, so this is the owner's instruction, not a CA approval, and the CA should still sign `Q1_RETRIEVAL_DECISION_DRAFT.md`.
- Client: `curl`, GET only, the project's identifying user agent, no cookies, no proxy, no spoofing, redirects limited to HTTPS. Official hosts
  only (`egazette.gov.in`, `www.indiacode.nic.in`, `incometaxindia.gov.in`). The unchanged `fetch_official_sources.py` was **not** run.
- Blocks were treated as final and not worked around: no browser-style headers, no retries after a 403, and the built-in browser was not used to
  get past a host that refuses automated clients.
- Each download went to its own folder outside the repository, was checked for the `%PDF` signature, was identity-read, then was copied into the
  knowledge base with the hash in the file name. Nothing existing was overwritten.

## Results (all times IST, +05:30)

| Time | Source | URL | Result | Stored as |
| --- | --- | --- | --- | --- |
| 20:34:17 | B-02 Finance (No. 2) Act, 2024 | `egazette.gov.in/WriteReadData/2024/256436.pdf` | **200**, 2,477,172 bytes, SHA-256 `16bf85c2bd66af15ba709816a8fd00501a9092e21ae3c9576537a435825ac73a` | `knowledge-base/03_Finance_Acts/Finance_No2_Act_2024__sha256-16bf85c2.pdf` |
| 20:34:18 | B-04 Notification 133/2025 | `incometaxindia.gov.in/news/notification-no-133-2025.pdf` | **403** (HTML, 434 bytes). Final | none |
| 20:34:18 | B-01 Act 1961, edition "as amended by Finance Act, 2024" | `incometaxindia.gov.in/documents/income-tax-act-1961-amended-by-finance-act-2024.pdf` | **403** (HTML, 484 bytes). Final | none |
| 20:36:27 | B-01 Act 1961 | `www.indiacode.nic.in/bitstream/123456789/2435/1/a1961-43.pdf` | **504** gateway timeout after 60 s (server-side, not a block) | none |
| 20:37:53 | B-01 Act 1961 (second attempt) | same | **504** again; stopped after two attempts | none |
| 20:38:17 | B-07 Notification 31/2023 | `egazette.gov.in/WriteReadData/2023/246047.pdf` | **200**, 1,470,244 bytes, SHA-256 `39597c79c0f477118ea830cbcb5973c8e81dd874f51b28b0d522288eebf40a6e` | `knowledge-base/06_Circulars_Notifications/Notification_No_31_2023_SO_2276E_s10_10AA_leave_encashment__sha256-39597c79.pdf` |

Identity read from the bytes by the assistant (not a named person):
- B-02: "THE FINANCE (No. 2) ACT, 2024, No. 15 of 2024, [16th August, 2024]", Gazette No. 18, New Delhi, Friday 16 August 2024.
- B-07: "S.O. 2276(E) … New Delhi, the 24th May, 2023 … Notification No. 31/2023/F. No. 200/3/2023-ITA-I", limit Rs. 25,00,000.

Manifest and register: `source_manifest.json` now has 55 sources (was 53) and `source_register.csv` has two matching rows, each marked
`RETRIEVED_PENDING_IDENTITY_CONFIRMATION` in its notes. These manifest edits need the usual reviewed commit before anyone relies on them.

## What the new sources show (full detail in `CA_ANSWER_SHEET_Q1_Q20.md`)

- The ₹75,000 new-regime standard deduction comes from Finance (No. 2) Act 2024, clause 10, p.21, but only for tax computed under 115BAC(1A)
  **clause (ii)**. Finance Act 2025, clause 25, confines clause (ii) to AY 2025-26 and puts AY 2026-27 under a new clause (iii), and Finance Act
  2025 has no conforming change to s.16. **That gap was closed by the Taxation Laws (Amendment) Act, 2025, section 3**, which inserts "or clause
  (iii)" in the proviso, deemed from 1 April 2025 (answer sheet 2.1). An intermediate version of this log and of the answer sheet treated it as open.
- No salary exemption or perquisite provision is amended by Finance (No. 2) Act 2024 beyond that proviso.

## Addendum — files supplied by the owner (24 November 2026, afternoon)

The owner downloaded three files in a browser from the CBDT host and attached them in chat. They were copied (the originals in `Downloads` are
untouched), hashed, identity-read and archived hash-named. The exact URLs and download times were not recorded by the owner; file times are 20:46
to 20:49 IST. The assistant additionally fetched the Taxation Laws (Amendment) Act 2025 from the e-Gazette at 20:52 IST, because the Act's
footnotes cite it as the source of the conforming s.16(ia) amendment.

| Source | SHA-256 | Size | Identity read from the bytes | Stored as |
| --- | --- | --- | --- | --- |
| Notification 133/2025 (B-04) | `31478959e34fac5c69ebaa7687cf210046b9f2c2a4c107779f0a65527cf42d48` | 700,492 | G.S.R. 555(E), 18 Aug 2025, Income tax (Twenty Second Amendment) Rules, 2025, F. No. 370142/27/2025-TPL; inserts rules 3C and 3D | `06_Circulars_Notifications/Notification_No_133_2025_…__sha256-31478959.pdf` |
| Income-tax Rules, 1962 (B-05) | `e5ef4405ccb7feb490c6c4ceab16acbd3a307f38ef99a7a32dc57fb7c82115b3` | 103,643,017 | "INCOME-TAX RULES, 1962 [NOTIFICATION NO. S.O. 969, DATED 26-3-1962]", CBDT consolidation, version stamp 2026-04-01; 629 pages | `02_Rules/1962_Rules/Income-tax_Rules_1962_cbdt_version_2026-04-01__sha256-e5ef4405.pdf` (git-ignored for size) |
| Income-tax Act, 1961 (B-01, B-08) | `73d264fd05bc3b19ee003f399aeb50faf7ea36a42f345fa94ebb9b3a2ad0cb93` | 179,141,656 | "INCOME-TAX ACT, 1961 [43 OF 1961] [AS AMENDED BY FINANCE ACT, 2026]", printed 22 May 2026; 1,118 pages | `01_Legislation/1961_Act/Income-tax_Act_1961_cbdt_print_…__sha256-73d264fd.pdf` (git-ignored for size) |
| Taxation Laws (Amendment) Act, 2025 | `efaae5fa7915248ae266fcaf8460a2a3bc0453c8d611ad706585e585d28800ba` | 502,685 | Act No. 29 of 2025, assented 21 Aug 2025; 4 pages | `03_Finance_Acts/Taxation_Laws_Amendment_Act_2025_No29__sha256-efaae5fa.pdf` |

Notes for the CA and the person confirming identity:
- The Act and Rules are **Income Tax Department consolidations**, not Gazette texts. The Act edition is "as amended by Finance Act, 2026", so for AY 2026-27 the earlier words come from the footnotes.
- The manifest id `LAW-1961-ACT-CONSOLIDATED-FA2026` (never retrieved) is left unchanged; the new file has its own id `LAW-1961-ACT-CBDT-PRINT-2026-05-22`.
- The two large files are listed in `.gitignore` so that about 283 MB of PDFs do not enter git history. The manifest keeps their hashes. If you would rather version them, Git LFS is installed (3.7.1) and can be set up as a separate step.
- Still not held: the Constitution (article 276), CBDT circulars, Form 16 samples (B-09), and a Gazette copy of the 1962 Rules amendments.

## What a person still has to download (as of the first draft; mostly done) (normal browser, official site, no automation)

Please save each file as served, do not rename it, then compute the hash and send the file and hash back, or place it under a new empty folder
and tell me the path. Record the time (IST), the final URL and the identity read from page 1.

| Blocker | What to fetch | Where to look |
| --- | --- | --- |
| B-01 | The Income-tax Act, 1961. **Preferred:** the edition "as amended by Finance Act, 2024" (so it pre-dates the 2025 amendments, which we hold separately), plus the edition "as amended by Finance Act, 2026" for comparison. The CA decides the cut-off per provision | `incometaxindia.gov.in` → Tax Laws & Rules → Acts → Income-tax Act, 1961. India Code `indiacode.nic.in/handle/123456789/2435` is an alternative when it is responding |
| B-04 | Notification No. 133/2025 (G.S.R. 555(E), 18 August 2025) | `incometaxindia.gov.in/news/notification-no-133-2025.pdf`, or the Gazette (Part II, Section 3(ii)) |
| B-05 | Income-tax Rules, 1962 as amended to 31 March 2026, in particular rules 2A, 2B, 2BB and 3, with each amending notification the CA relies on | `incometaxindia.gov.in` → Tax Laws & Rules → Rules |
| B-06 | The CBDT circulars on landlord PAN for HRA, Form 12BA, and the regime declaration. **The CA must first supply the circular numbers** | CBDT circulars portal |
| B-03 | The earlier Finance Acts that set the old-regime ₹50,000 and the s.16(ii)/(iii) wording, unless the B-01 edition reproduces them | e-Gazette or India Code |

Hash on Windows (PowerShell): `Get-FileHash -Algorithm SHA256 "<path to the file>"`.

## Still needed from people, not from any download

- A named person to confirm the identity of the two retrieved files, and the CA to confirm the provisions read (`SALARY_CA_DECISION_REGISTER.md`
  section 2 rows FA-2024 and N31 do not exist yet; add them when the CA is ready, because I did not edit the register).
- The CA's Q1 signature, which regularises this retrieval.
