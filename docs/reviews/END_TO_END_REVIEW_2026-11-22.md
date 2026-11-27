# SVMD TaxSuite — end-to-end review

**Date:** 22 November 2026. **Repository state:** `cf98701` (32 commits, local only).
**Reviewer scope:** architecture, law and source readiness, computation engine, workflow and UI,
data and security, operations, quality process, and the gap to replacing Winman.

---

## 1. Verdict

The platform underneath is strong: tenant isolation, sessions, provenance, maker-checker, the
pinned and traced computation runs, and the rule-release discipline are better than most
commercial tax software. **What is weak is everything a CA actually touches:**

1. **The tax logic itself.** Two engine behaviours are wrong in ways a real return would expose
   (regime election ignored, and instalment-shortfall interest computed over the wrong period and
   base).
2. **The legal sources.** Neither Act nor either set of Rules is archived. Only Finance Act 2025
   exists as bytes.
3. **The preparer experience.** A preparer still cannot enter income, deductions or credits in the
   browser. The screens read as engineering consoles, not a fast CA tool.
4. **The output.** There is no computation print, no ITR JSON and no schema validation, so nothing
   can be filed yet.

The proposed milestones are mostly right. They are missing the three things that turn this into
tax software: correct law logic proven by golden cases, a data-entry workspace, and the
computation-print-to-ITR-JSON output.

**Honest distance to "replaces Winman":** today it covers a slice of an ITR-1 salaried case on
synthetic rules. Winman-class coverage (all ITR forms and assessee types, TDS returns, audit
reports, multi-year carry-forwards, bulk processing, notices) is a multi-year programme. The
realistic goal for 2027 is to replace Winman **for the firm's individual and HUF returns
(ITR-1/2/4) under the Income-tax Act 2025 for Tax Year 2026-27**, and keep Winman for the rest.

## 2. What was checked

| Check | Result |
| --- | --- |
| `pnpm verify` (embedded PostgreSQL, migrations 001–008 as migration role, restricted runtime roles, all gates, tests forced past Turbo cache) | **Passed.** Unit and integration tests: 484 passed, 1 skipped, 0 cached. Playwright browser suite (run inside verify): 33 passed, 1 skipped (the headed-only PDF check). |
| Code reading | engine (`compute.ts`, `computation/*`), interest and rounding, application computation service, role guard, extractor factory, migrations, OpenAPI surface, web screens |
| UI | The Playwright suite above, plus the recorded screenshots in `docs/evidence/p4/` (dashboard, case workspace, wizard, computation review). I did not click through the app by hand. |
| Legal sources | `knowledge-base/01_Legislation`, `02_Rules`, `03_Finance_Acts`, the ITR-1 source matrix, transition notes |
| Not verified | Redis, MinIO, ClamAV and a real Keycloak realm are still never run live; tests pass on synthetic data only, so they say nothing about correctness against real law |

## 3. Scorecard

| Area | Rating | Summary |
| --- | --- | --- |
| Architecture | Strong | Modular monolith, R5 separation of engine and form adapters, pure deterministic engine, release envelopes, typed contracts end to end |
| Security and tenancy | Strong | Forced RLS, restricted runtime roles with a startup guard, hashed sessions, CSRF, RBAC with MFA, rate limits, helmet, append-only history |
| Provenance and audit | Strong | Snapshots, revisions, run pinning (snapshot, release, input and result hashes), supersession, maker-checker bound to hashes |
| Legal source readiness | **Critical gap** | No Act or Rules archived; register inconsistent about which Finance Act governs AY 2026-27 |
| Computation correctness | **Critical gap** | Regime election ignored; instalment interest wrong; only synthetic tests; 0 golden cases |
| Preparer workflow and UX | **Weak** | Good wizard skeleton; no data entry; engineering language; long read-only pages |
| Data import | Weak | One self-generated Form 16 layout; no prefill, AIS, 26AS, broker or Tally import |
| Return output and filing | Not started | No computation print, no ITR adapter, no schema validation, no JSON export |
| Operations and reliability | Weak | No Git remote, no backup or restore, no monitoring, no deployment target; Redis, S3, ClamAV, Keycloak never live |
| Delivery process | Mixed | Excellent evidence discipline; work spread across 27 in-progress tickets with 7 done |

## 4. Critical findings (fix before new features)

### C1. The engine ignores the taxpayer's regime election

`selectRegime()` in `packages/tax-engine/src/compute.ts:477` receives `selected` but never uses
it. It always picks the regime with the lower liability. The screenshot
`docs/evidence/p4/10-case-workspace.png` shows a case with election `REGIME_PREFERENCE = OLD_REGIME`
that was computed under NEW, with only an `ELECTIONS_NOT_APPLIED` warning.

Why it matters: under the 1961 Act from AY 2024-25 the new regime is the default and the old
regime applies only when the taxpayer validly opts out (s.115BAC). Whether an opt-out is valid
depends on facts such as whether the return is filed by the due date and whether there is business
income. "Pick the cheaper one" will produce wrong returns, for example a belated return where the
opt-out is not available. *CA to confirm the exact conditions; this is the reason it must be a
released rule plus a case fact, not engine logic.*

Fix: the computed regime must come from the election and its eligibility conditions, with both
regimes still shown for comparison. A missing or invalid election should be a blocker in FINAL
mode.

### C2. Instalment-shortfall interest (s.234C-type) uses the wrong period and the wrong base

In `packages/tax-engine/src/computation/interest.ts:407–470` (`computeInstalments`):

- **Period:** each instalment's interest runs from the instalment due date **to the filing date**
  (`monthsBetween(instalment.dueDate, filing, …)`). As I read s.234C, interest for each instalment
  runs for a fixed period (three months, and one month for the last instalment), not until filing.
  The computation-review screenshot shows "14 month(s)" for the instalment line.
- **Base:** the required amount is a percentage of `taxBeforeInterest`, which is the gross
  liability **before TDS/TCS**, and only advance tax and self-assessment tax count as paid. A fully
  TDS-covered salaried taxpayer with no advance tax would be charged large instalment interest.
  As I read the section, the base is tax on returned income **less** TDS/TCS and certain reliefs.
- **Safe harbour:** the 12% and 36% thresholds for the first two instalments cannot be expressed.
- **Related gaps in the shortfall (s.234B-type) path:** the "advance tax paid is less than 90% of
  assessed tax" condition cannot be expressed (only an absolute `minimumBase` exists), and interest
  on a reduced base after a part self-assessment payment is not modelled.

Root cause: the engine hardcodes a **generic** shape for interest in code, and releases only fill
in numbers. Interest provisions have provision-specific structures. The synthetic tests check the
generic shape, so they cannot catch this.

Fix: write provision-specific modules (s.234A, s.234B, s.234C for the 1961 Act, and the
corresponding 2025 Act sections when mapped), each from a CA-reviewed calculation specification
and proven by golden cases. Until then, treat the interest output as unverified even in PREVIEW.
*All interest points above are subject to CA confirmation under R2.*

### C3. The primary law is not in the knowledge base

- `knowledge-base/01_Legislation/1961_Act/` and `2025_Act/` contain only `official_source.url`.
- `knowledge-base/02_Rules/1962_Rules/` and `2026_Rules/` contain only a README or a URL file.
- Only `03_Finance_Acts/Finance_Act_2025.pdf` exists as archived bytes.
- `ITR-1_LEGAL_SOURCE_MATRIX.md` says at line 42 that the Finance Act 2025 text is not in the
  knowledge base, and at line 129 that it was retrieved. It also targets the 1961 Act "as amended
  by Finance Act 2026" for AY 2026-27.
- `docs/PROJECT_STATUS.md` lists Finance Act 2026 as an AY 2026-27 blocker. AY 2026-27 rates come
  from Finance Act 2025. This mixes frameworks in the documentation, which R3 forbids in code.

Fix: get CA-supplied copies of the 1961 Act (as applicable to AY 2026-27), Rules 1962, the 2025
Act and Rules 2026. Archive and hash them, then correct the matrix and status so each period cites
the right Finance Act. Nothing statutory can be released until this is done.

### C4. A preparer cannot enter the return in the browser

The API has full CRUD for income items, deductions, credits and elections. The web case workspace
is read-only apart from income categories. The wizard says amounts are entered "in the case
workspace after the case exists", but there is nowhere to enter them. Entering the return is the
core job of the software and the main thing Winman users do all day.

Fix: make the workspace editable section by section (salary, other income, house property,
deductions, taxes paid, elections), with inline validation, autosave against the existing ETags,
keyboard entry, and immediate PREVIEW recomputation.

### C5. The only copy of the code is on one disk

There is still no Git remote (`git remote -v` is empty) and no backup of the development database
or documents. Add a private remote now. OPS-001 is correctly on the list, but it covers data, not
source code.

## 5. Important findings

### Computation and law

- **No golden cases (0 of 25).** C1 and C2 exist because only synthetic parameters and
  hand-derived results test the engine. The CA golden cases are the critical path, more than any
  engineering ticket.
- **Elections in general are not applied** (`ELECTIONS_NOT_APPLIED`). Many outcomes depend on
  elections: regime, s.89 relief, and later capital-gains and presumptive options.
- **Facts are loosely typed.** The workspace shows `SALARY_TAXABLE` and `TDS_DEDUCTED` with type
  `STRING`. Money facts should be typed decimals end to end.
- **Multi-year data is not designed yet.** Carry-forward losses, unabsorbed depreciation, MAT/AMT
  credit and year rollover are central to Winman-style practice. TAX-006B is "Not started". Design
  the cross-year ledger before building more case-scoped tables.
- **Assessee types:** the domain lists individual, HUF, firm, company, AOP/BOI and trust. The
  engine supports individual salary and other-source income only. That is fine, but should be
  explicit in the UI so a firm or company case cannot be started.

### Workflow and UX (against "state of the art, extremely easy")

Strengths: clean visual base, sensible six-step wizard, stale-edit recovery, clear provenance,
CSRF-safe fetches, no sensitive data in browser storage.

Problems:

- **Engineering language everywhere.** Examples: "Readiness is derived from recorded evidence
  only…", "typed case-setup selection", "Genuine blockers", "Selection only: this records…".
  A preparer needs short task language.
- **Identifiers instead of names.** The case title is a UUID ("Case cb48279c…"), and the screens
  show raw codes (`ITR_DUE_DATE`, `SALARY.GROSS`) and source-fact UUIDs.
- **Single, very long pages.** The workspace is about 4,500 px of stacked sections. The computation
  review shows 43 trace lines with both regimes interleaved, instead of a summary with
  side-by-side regimes and drill-down.
- **Contradictory status.** The same case shows status "Ready for review" while readiness reports
  3 of 7 steps done and the preparer unassigned.
- **Small defects.** The stepper label "You are here" is clipped (`16-wizard-income.png`, removed with the wizard on 27 November 2026; see git history).
- **No power-user features.** Winman users expect keyboard-first dense entry grids, quick client
  switching, year rollover, bulk actions and a printable computation in the standard format.

Recommendation: before building more screens, get a design pass on the information architecture:
client list → client → year → return, with a left navigation of schedules, an always-visible tax
summary panel, and plain language. Keep the "not a tax result" banner, but show it once, not in
every section.

### Data import

- The only PDF parser handles one layout the project generated itself. Real TRACES Form 16 layouts,
  scanned PDFs and OCR are untested.
- Prefill, AIS and 26AS imports (IMP-001) are the highest-value import for individual returns and
  are structured data, so they are more reliable than PDF parsing.

### Operations and reliability

- Redis, the S3 store, ClamAV and Keycloak have never been run live. The production topology is
  unproven.
- No backup or restore, no monitoring and no deployment environment exist.
- The hosted CI workflow has never run (no remote).

### Delivery process

- The backlog has 27 tickets in progress and 7 done. The evidence discipline is excellent, but
  work keeps widening. Limit work in progress and close tickets.
- Documentation is still large. `docs/PROJECT_STATUS.md` is the right single source, but it is
  dense; give it a one-screen summary at the top.

## 6. Gap to replacing Winman

I have not verified Winman's current feature list. The rows below are capabilities typical of
established Indian desktop tax suites such as Winman, used as a benchmark.

| Capability | Typical in Winman-class suites | TaxSuite today |
| --- | --- | --- |
| Client master, year rollover | Yes | Client master yes; no year rollover |
| ITR-1 / ITR-4 (individual, presumptive) | Yes | ITR-1 engine slice on synthetic rules; no adapter |
| ITR-2 / ITR-3 (capital gains, business) | Yes | Not started |
| ITR-5 / 6 / 7 (firms, companies, trusts) | Yes | Not started |
| Computation of income print | Yes | No |
| ITR JSON generation and schema validation | Yes | No |
| Prefill, AIS and 26AS import and matching | Yes | No |
| Capital gains (equity, MF, property) with grandfathering and indexation | Yes | No |
| Carry-forward losses and depreciation across years | Yes | No |
| Advance tax estimate, challan preparation | Yes | No |
| TDS returns (24Q / 26Q / 27Q / 27EQ) | Commonly in the suite | No |
| Tax audit reports (3CA / 3CB / 3CD, Form 26 under new Rules) | Commonly in the suite | No |
| Notices, rectification, revised returns, demand tracking | Yes | No |
| Bulk processing and status tracking across clients | Yes | Dashboard only |
| E-filing integration | Yes (various) | Deliberately disabled (R11) |
| Multi-user, maker-checker, audit trail, firm isolation | Limited in desktop tools | **Stronger than typical** |
| Traceable computation with legal citations | Limited | **Stronger than typical** |

The differentiators (multi-user web, maker-checker, traceability, provenance) are real. Lead with
them while the coverage catches up.

## 7. The proposed milestones

| Milestone | Assessment |
| --- | --- |
| Close WF-001A | **Yes, but redefine it.** "Complete preparer workflow" must include data entry (C4), elections (C1) and live PREVIEW recomputation. Without data entry, closing WF-001A closes the wrong thing. |
| WF-001B server draft and resume | **Defer.** The wizard is six short steps. Section autosave on the case workspace (the existing ETags) gives preparers more value. |
| IMP-001 prefill and AIS imports | **Yes, high value.** Pin the official JSON formats like ITR schemas (release, hash, retrieval date). Everything imported stays a proposal (R12). |
| REC-002 TDS and salary vs Form 16 | **Yes, pair it with IMP-001.** AIS/26AS against Form 16 against entered values is the core ITR-1 check. |
| OPS-001 backup and restore | **Yes, and add a Git remote first.** Must be done before any real client document is stored. |

**Missing from the list:**

1. Fix C1 and C2, and rebuild interest as provision-specific modules from a CA specification.
2. Archive the primary law and correct the source register (C3).
3. The first five CA golden cases (QA-001A/B/C).
4. Computation print (PDF in the standard format CAs hand to clients).
5. The ITR adapter, official schema validation and JSON export (ITR-002A, ITR-003, ITR-004). This is
   the first output that can actually be filed.
6. A decision on the target season: Tax Year 2026-27 under the Income-tax Act 2025, filed in 2027.
   AY 2026-27 is useful mainly as golden-case regression data.

## 8. Recommended sequence

**Step 0 — this week (housekeeping and correctness):**
Git remote; fix C1; mark interest as unverified and write the CA interest specification; fix the
source register (C3); one-screen summary on `PROJECT_STATUS.md`.

**Step 1 — preparer workspace (WF-001A redefined):**
editable schedules with autosave, elections, live PREVIEW, side-by-side regimes, plain-language
copy, names instead of IDs, a design pass on navigation.

**Step 2 — data in (IMP-001 + REC-002):**
prefill/AIS/26AS import as proposals, matching against Form 16 and entered values, mismatch queue.

**Step 3 — first statutory slice (needs the CA):**
archived law → first DRAFT release for the target period → 5 golden cases → engine passes them →
CA approves the release.

**Step 4 — output:**
computation print, ITR-1 adapter, official schema and business-rule validation, JSON export,
maker-checker on the export hash, manual filing tracker.

**Step 5 — operations (in parallel from Step 1):**
OPS-001 backup and restore drill, OPS-002 monitoring, a staging deployment with live Redis, S3,
ClamAV and Keycloak.

**Then widen coverage in this order:** house property → ITR-4 presumptive → capital gains and ITR-2
→ loss carry-forward ledger → ITR-3. TDS returns, audit reports and non-individual returns come
after that.

## 9. What is solid and should be kept

- Forced row-level security plus explicit firm filters plus restricted roles with a startup guard.
- Opaque hashed sessions, CSRF bound to the session, PKCE and nonce, no auto-provisioning, MFA for
  reviewers.
- Fail-closed scanner, extractor and field encryption.
- Append-only revisions, immutable snapshots, computation runs pinned by hashes, supersession, and
  maker-checker bound to the result hash.
- Decimal strings everywhere, an isolated decimal configuration, a pure engine with a full trace.
- Rule releases with archived-source hashes, CA approval scopes, golden-fixture gates and lock
  files.
- ERI disabled; filing stays manual (R11, R14).
- The habit of recording exactly what was and was not verified.
