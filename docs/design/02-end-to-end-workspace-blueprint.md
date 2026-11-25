# SVMD TaxSuite — End-to-End Workspace Blueprint (Winman Replacement)

**Document ID:** `02-end-to-end-workspace-blueprint.md`  
**Role:** Lead Product & UX Architect  
**Status:** Design Specification (Interactive Prototype Contract + Production Next.js Architecture)  
**Target Resolution:** `1366×768` minimum desktop baseline, scaling fluidly to `1440×900` and `1920×1080+` (with mobile-responsive Client Document Portal at `372px+`)  
**Grounding Audit:** [01-winman-gap-and-domain-audit.md](file:///d:/Codes/Income%20Tax%20Tool/docs/design/01-winman-gap-and-domain-audit.md)  
**Controlling Rules:** `AGENTS.md` (R1–R15), `SVMD_TaxSuite_Technical_Specification_v2.md`, `LEGAL_ROUTING_AND_RULE_RELEASES.md`, `RBAC.md`

---

## 1. Product Thesis: Replacing & Surpassing Winman

As established in the 12-domain gap audit ([01-winman-gap-and-domain-audit.md](file:///d:/Codes/Income%20Tax%20Tool/docs/design/01-winman-gap-and-domain-audit.md)), the current Wave 1–6 web app (`1,132-line` 6-step `new-case-wizard.tsx` and `1,325-line` 11-panel vertical `case-workspace.tsx`, with `packages/tax-engine/src/compute.ts` supporting only Salary, Other Sources, Exempt, and Agricultural income) leaves critical parity gaps against Winman.

Winman Software became the default workhorse in Indian CA practices for three valid reasons that modern SaaS tools routinely break:
1. **Single-workspace velocity:** Preparers see the entire return context without losing place in an 8-step modal wizard.
2. **Keyboard-first tabular density:** Rapid `Tab` / `Enter` / `Arrow` entry across heads, schedules, and ledgers with immediate numeric recalculation.
3. **Accounting-to-tax bridge:** Direct Trial Balance import from Tally into P&L, Balance Sheet, Form 3CD, and ITR schedules.

However, legacy desktop tools like Winman fail modern CA practice governance in ways SVMD TaxSuite must structurally eliminate:
- **Zero evidence-to-number provenance:** A figure typed in a cell cannot be traced back to Form 16 Part B page 2, AIS transaction ID, or a broker contract note.
- **Opaque black-box computation:** No line-by-line statutory trace (`ruleReleaseId`, section, formula, rounding under Sec 288A/288B).
- **No multi-source reconciliation engine:** AIS, TIS, Form 26AS, and Form 16/books mismatches require manual Excel VLOOKUPs instead of exact-paisa candidate matching (`MATCHED`, `NEEDS_REVIEW`, `MISSING_A`, `MISSING_B`, `POSSIBLE_DUPLICATE`).
- **Weak maker-checker & schema safety:** No immutable SHA-256 payload-hash lock tying reviewer sign-off to the exact exported ITR JSON bytes and pinned official schema release.
- **Act-transition fragility:** No hard boundary separating `AY 2026-27` (Income-tax Act, 1961 / Rules, 1962) from `Tax Year 2026-27` (Income-tax Act, 2025 / Rules, 2026).

**Design Ideology (Evolution of v3 → v4 → v6):**  
We preserve v4's **Exception-Driven Practice Queue** and **5-Lens perspective switching**, and anchor the active return experience in **v6's Section Workbench**:
- **Dark Night Indigo (`#15173a`) Left Rail** provides calm, permanent orientation (Practice Modes + Client Card + Section Progress Tree).
- **Crisp Paper Center Workbench (`#ffffff`)** keeps one active section focused at a time: top KPI strip -> component table with **inline working bars** (e.g., HRA Rule 2A least-of-3, 112A ₹1.25L exemption meter, 80C/80D caps) -> **docked Evidence & OCR/AIS Inspector** -> collapsible bottom **Activity / Reviewer Notes / Audit Trail Drawer**.
- **Right Consequence & Readiness Rail (`300px`)** continuously shows Regime Comparison (Old vs New u/s 115BAC(1A)), live Computation Summary Waterfall, Credits & Balance Payable/Refund, 3-Dimension Readiness Checks, and honest R1–R15 Governance status.

---

## 2. Information Architecture (3-Tier Navigation Without Clutter)

```
TIER 1: Firm Mode Switcher (Top of Dark Indigo Left Rail)
├── Practice Queue        (Season Board · 214-Client Exception Lanes · Bulk AIS/Review Ops)
├── Client Return         (Active Return Workbench · 3-Column Layout)
├── Notices & 143(1)      (Firm-wide 143(1) Intimations · 139(9) Defective · 154 Rectification)
└── Practice Ops          (Advance Tax Calendar · Billing/Fee Tracker · Statutory Registers · Stage 0B /control)

TIER 2: Client Context & Section Tree (Left Rail when in Client Return)
├── Client Master Card    (Masked PAN · AY/TY & Act Badge · ITR Form · Status · ETag)
├── Setup                 (Assessee & Master · Filing & Residence)
├── Income Heads          (Salary · House Property · Capital Gains · Business & 3CD · Other Sources · Exempt & Clubbing)
├── Deductions & Losses   (Chapter VI-A & Limits · Set-Off & Carry-Forward Losses)
├── Taxes & Waterfall     (TDS, TCS & Challans · Tax, 234A/B/C & Waterfall)
└── Cross-Lens Shortcuts  (AIS/26AS/Docs · Books & 3CD · Portal ITR Form · Review & Sign-Off)

TIER 3: 5-Lens Switcher (Sticky Top Bar inside Client Return — zero context loss)
├── [1] Computation       (Active Section Workbench + Inline Working + Docked Evidence)
├── [2] AIS / 26AS / Docs (4-Source Department Reconciliation + OCR Fact Proposals)
├── [3] Books & 3CD       (Tally TB Import -> ITR Link -> P&L / B/S -> 3CB/3CD Clauses)
├── [4] Portal ITR Form   (Schedule-by-Schedule JSON Mirror + Live Schema Error Locator)
└── [5] Review & Filing   (Diff-Only Reviewer Queue · Hash Lock · Manual JSON Export · 143(1))
```

### 2.1 Viewport Budget & Layout Grid (`1366×768` Native Fit)

Unlike fixed-pixel mockups that scale via CSS transforms or overflow horizontally at `1366px`, the production and prototype shell uses fluid viewport-locked grids:
- **Client Return Mode (`>=1280px`):**
  - Grid: `grid-template-columns: 228px minmax(0, 1fr) 300px;` (`228 + 838 + 300 = 1366px` — zero horizontal scroll).
  - Left Rail: `228px` fixed, `height: 100vh`, internal vertical scroll for long section trees.
  - Center Workbench: `minmax(0, 1fr)`, vertical flex column:
    - Sticky Top Bar (`46px`): Breadcrumb + 5-Lens Switcher + `Ctrl+K` Command Trigger + Alert Bell.
    - Scrollable Body (`flex: 1; overflow-y: auto; padding: 16px 20px;`).
    - Collapsible Bottom Drawer (`36px` collapsed bar; `200px` expanded height): `Reviewer Notes` | `Audit Trail` | `Package & Hash History`.
  - Right Consequence Rail: `300px`, `height: 100vh; overflow-y: auto;`, background `#fbfbfd`, left border `1px solid var(--line)`.
- **Firm Modes (`Practice Queue`, `Notices & 143(1)`, `Practice Ops`):**
  - Grid: `grid-template-columns: 228px minmax(0, 1fr);` so dense client tables, 4-column notice diff grids, and advance-tax calendars get `1138px` of clean width at `1366×768`.
- **Responsive Breakpoint (`<1280px`):**
  - Right Consequence Rail collapses into a slide-over drawer toggled by a persistent bottom summary pill (`Total Income | Tax | Net Payable/Refund · Open Summary`), keeping center editing usable on `1024px` tablets/small laptops.

---

## 3. Visual Design System & Tokens (Refined v6)

### 3.1 Typography & Numeric Precision
- **Primary Sans:** `'Geist', 'Segoe UI', system-ui, -apple-system, sans-serif` (`13px` base body, `1.45` line-height for workbench density; `20px–22px` bold `-0.02em` tracking for section titles).
- **Numeric Discipline:** Every financial cell, total, KPI, and diff amount MUST apply `.num { font-variant-numeric: tabular-nums; }` with Indian numbering system (`en-IN`: `₹14,20,000` or `₹14,20,000.00` when paise matter in reconciliation).
- **Monospace:** `.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }` for PAN, TAN, BSR/Challan serials, SHA-256 payload hashes, JSON paths (`Form_ITR1.ScheduleS.TotIncUnderHeadSalaries`), and Rule Release codes.

### 3.2 Color Tokens & Strict Semantic Discipline

| Token | Hex | Role & Strict Usage Rule |
|---|---|---|
| `--bg` | `#eef0f6` | Outer stage backdrop |
| `--paper` | `#ffffff` | Primary card, table, and workbench surface |
| `--soft` | `#f7f8fb` | Table header, secondary wells, collapsed drawer bar |
| `--line` / `--line2` | `#e7e8f0` / `#dcdeea` | Hairline 1px borders, input outlines |
| `--ink` / `--ink2` | `#0f1130` / `#373a59` | Primary headings & tabular values / secondary body copy |
| `--muted` / `--faint` | `#676b8a` / `#9da0b8` | Labels, legal section tags, empty-state metadata |
| `--nav` / `--nav2` | `#15173a` / `#1f2252` | Night Indigo left rail & client context card |
| `--navtx` | `#aeb1d6` | Left rail muted label text (`#ffffff` for active values) |
| `--ind` / `--ind2` | `#4f46e5` / `#4338ca` | Primary interactive CTA, active regime border, focus ring |
| `--ind50` / `--ind100` | `#eef0ff` / `#e0e3ff` | Active selection tint, AIS source badge, KPI highlight cell |
| `--ok` / `--ok50` | `#0b8a5f` / `#e6f6ef` | **STRICT:** Verified / Confirmed / Matched / Refund / Passed ONLY |
| `--amb` / `--amb50` / `--ambl` | `#b45309` / `#fff5e1` / `#fde7b8` | **STRICT:** Needs Review / Mismatch / Awaited / Preview Warning ONLY |
| `--bad` / `--bad50` | `#be123c` / `#fff1f2` | **STRICT:** Hard Schema Blocking Error / Validation Fail / ERI Disabled |

### 3.3 Five Legal Head Colors (Subtle Orientation, Zero Badge-Spam)
Never render full-bleed rainbow cards. Use the 5 head colors strictly as a `3px` left accent bar on section headers or an `8px` circular/rounded swatch in the Left Rail and KPI breakdowns:
- **Salary:** `--h-sal: #4f46e5` (Indigo)
- **Business & Profession (PGBP):** `--h-biz: #0d9488` (Teal)
- **House Property:** `--h-hp: #ea580c` (Orange)
- **Capital Gains:** `--h-cg: #c026d3` (Magenta)
- **Other Sources:** `--h-oth: #65a30d` (Olive)

### 3.4 Zero Badge-Spam & Visual Calm Rules
1. Maximum **1 status indicator** per table row (leading `16px` circle: Emerald checkmark, Amber dot, or Empty grey ring) + at most **1 source chip** (`Form 16`, `AIS`, `26AS`, `Tally`, `Entered`, `Rule`).
2. Do not repeat "Draft" or "AY 2026-27" on every card; state them once in the Left Rail Client Card and Top Context Bar.
3. Unapplicable rows under the active regime (e.g., Sec 10(13A) HRA or Sec 80C under New Regime 115BAC(1A)) stay visible in **dimmed muted text** (`opacity: 0.52`) with a subtle `"Old regime only"` note so the CA never wonders if data was deleted.

---

## 4. Keyboard-First & Winman-Speed Ergonomics

CA preparers process dozens of returns per day and demand zero-mouse speed:

| Shortcut | Action | Context |
|---|---|---|
| `Ctrl+K` / `Cmd+K` | Open Global Command Palette | Anywhere — jump to client/PAN, jump to section, toggle regime, run action |
| `Alt+1` … `Alt+9` | Jump to Left Rail Sections (`1` Assessee .. `9` Review) | Client Return |
| `Alt+L` | Cycle 5 Center Lenses (`Comp` → `AIS` → `Books` → `Portal` → `Review`) | Client Return |
| `Alt+R` | Toggle Old vs New Regime (updates comparison & workbench live) | Client Return |
| `Ctrl+I` | Open AIS / 26AS / Document Reconciliation Lens | Client Return |
| `Ctrl+E` | Open `"Explain Every Rupee"` Tax Waterfall Modal | Client Return |
| `Ctrl+B` | Toggle Bottom Audit / Reviewer Notes Drawer | Client Return |
| `↑` / `↓` / `Enter` | Spreadsheet-style vertical navigation across editable money cells | Any Section Table |
| `Space` | Confirm / Tick selected AIS or Reconciliation line | Reconciliation / Review |
| `Esc` | Collapse inline working / Close Command Palette or Explain Modal | Anywhere |

**Command Palette (`Ctrl+K`) Verbs:**
- **Clients:** `"Meera Iyer"`, `"ABCDE1234F"`, `"Rao Traders"`, `"ITR-3"`
- **Sections & Lenses:** `"Salary"`, `"HRA"`, `"Capital Gains"`, `"3CD"`, `"Tally"`, `"234B"`, `"Schema"`, `"143(1)"`
- **Instant Commands:** `"Switch to Old Regime"`, `"Switch to New Regime"`, `"Open Explain Waterfall"`, `"Bulk Tick Exact AIS Matches"`, `"Filter Exceptions Only"`, `"Switch to Practice Queue"`

---

## 5. Complete Screen-by-Screen & Module-by-Module Blueprint

### Module 1: Practice Command Center (Season Queue)
- **Mode ID:** `practice` (`renderMode('practice', ...)`, 2-column layout: `228px` Left Rail + Fluid Canvas)
- **Top Season Pulse Band (Night Indigo `#15173a`):**
  - Left: Season countdown (`37 days` until belated/revised window 31 Dec, or configurable statutory filing window from released `tax_periods`) + filed counter (`146 of 214 filed`).
  - Right: Interactive stacked progress bar segmented by stage (`38 Ready to Review`, `14 Need Preparer`, `9 Waiting on Client`, `7 With Reviewer`, `146 Filed`). Clicking a segment switches the active lane.
- **Exception-Grouped Lanes:**
  - `Ready to Review` (100% AIS/26AS matched, ready for batch send to Reviewer)
  - `Need You (Exceptions)` — grouped by root cause so one action clears a cluster:
    - *AIS differs from return entry* (e.g., SBI FD interest ₹40,000 vs ₹42,310)
    - *Capital gains mismatch / duplicate AIS trade*
    - *Form 16 / Broker statement awaited*
    - *Refund bank account not selected / pre-validated*
  - `Waiting on Client` (with days-waiting & 1-click WhatsApp/Email document portal reminder)
  - `With Reviewer` (shows version, hash, assigned reviewer)
  - `Filed` (acknowledgement number, e-verification status, 143(1) processing outcome)
- **Dense Filterable Firm Grid:** Filter pills for `ITR Form (ITR-1..7)`, `Framework (AY 2026-27 Act 1961 / TY 2026-27 Act 2025)`, `Assigned Manager/Preparer`, and `Exceptions Only` toggle.
- **Floating Bulk Action Bar:** Appears on checkbox selection (`Tick Exact AIS Matches`, `Pull Latest AIS/26AS Batch`, `Send Batch to Reviewer`, `Send Client Reminder`).

### Module 2: Client Master, Single-Screen Onboarding & AY/TY Dual-Framework Switcher
- **Section IDs:** `assessee`, `filing` (plus `New Client` modal/view)
- **Single-Screen Client Onboarding (from v3 evolution):**
  - Left card: Assessee Identity (`PAN` with masked view + authorized reveal toggle + keyed fingerprint indicator, `Name`, `DOB`, `Father's Name`, `Aadhaar/Status`, `Mobile/Email`, `Address`, `Residential Status u/s 6`: ROR / RNOR / NR with day-count helper).
  - Right card: Active Heads of Income & Source Count Steppers (`Salary [1]`, `Self-Occupied HP [0]`, `Let-Out HP [1]`, `Business/Profession [0]`, `Capital Gains [1]`, `Other Sources [1]`) + Prior-Year Roll-Forward (`Import Prior-Year Return JSON / Losses`).
- **AY / TY Dual-Framework Switcher (R3 Strict Isolation):**
  - Located inside the Left Rail Client Card and `Filing & Residence` header.
  - Clearly distinguishes:
    - **`AY 2026-27 (FY 2025-26)` → Income-tax Act, 1961 & Rules, 1962** (Active production preparation track for ITR-1..4).
    - **`Tax Year 2026-27 (FY 2026-27)` → Income-tax Act, 2025 & Rules, 2026** (Isolated framework track; shows explicit R3/R10 banner noting Sec 536 savings & transition forms — e.g. Forms 3CA/3CB/3CD → unified Form 26, Forms 15CA/15CB → 145/146 — and blocks statutory JSON export until notified TY 2026-27 schemas/validators are archived and CA-approved).
  - Switching framework changes the active case period context and never shares parameters or provision numbers across Acts.

### Module 3: Income Heads Workbench (All 5 Heads + Exempt + Clubbing)

Every head follows the **v6 Section Workbench anatomy**:
1. **Header:** Head icon (tinted in head color) + Title + Statutory section subtitle + Primary CTA (`Import ...` / `Mark Section Done`).
2. **4-Cell KPI Strip:** Gross -> Exemptions -> Deductions -> Net Income Under Head (highlighted in head tint).
3. **Component Table:** Columns `Status | Component | Amount (₹) | Treatment | Section | Source` with **inline expandable workings** right beneath flagged or detailed rows.
4. **Docked Evidence & Source Inspector:** Attached documents (`Form 16`, `Rent Agreement`, `Zerodha Tax P&L`, `Home Loan Cert`) paired with an interactive OCR/Source snippet viewer showing highlighted extracted fields vs confirmed values (R12).

- **3A. Salary (`salary`, Indigo `#4f46e5` — Default Workbench in `core.js`):**
  - Multi-employer tab strip (`Employer 1`, `Employer 2`, `+ Add Employer`).
  - Rows: Basic (`17(1)`), DA (`17(1)`, counts for HRA), HRA (`10(13A)`), Special Allowance, Perquisites (`17(2)` / Form 12BA), Profits in lieu (`17(3)`), Gross Salary total, Standard Deduction (`16(ia)`: ₹50,000 Old / ₹75,000 New u/s 115BAC(1A)), Entertainment Allowance (`16(ii)` Govt only), Professional Tax (`16(iii)`, capped ₹2,500), and Arrears Relief (`Sec 89(1)` / Form 10E link; Form 39 under Rules 2026).
  - **Inline Working:** HRA Rule 2A **Least-of-3 Bar Comparison** (`1. Actual HRA Received`, `2. Rent Paid - 10% of (Basic+DA)`, `3. 50% Metro / 40% Non-Metro`) + `"Why review: rent receipts cover 10 of 12 months"` + `"Request missing receipts"` button.
  - Dimmed automatically with `"Nil under New Regime"` badge when `regime === 'new'`.

- **3B. House Property (`house-property`, Orange `#ea580c`):**
  - Property switcher tabs (`Property 1: Self-Occupied`, `Property 2: Let-Out`, `+ Add Property`) + Co-owner share % & Tenant PAN (mandatory when annual rent > ₹50k/month or TDS u/s 194-IB).
  - Rows: Gross Annual Value (GAV) / Municipal Valuation, Less Municipal Taxes paid, Net Annual Value (NAV), Less Standard Deduction `24(a)` (30% of NAV, rule-computed), Less Interest on Borrowed Capital `24(b)` (inline cap indicator: ₹2,00,000 cap for Self-Occupied in Old; `Nil` allowed for Self-Occupied in New Regime 115BAC; full interest for Let-Out with ₹2,00,000 inter-head loss set-off cap in Old and no inter-head set-off in New).

- **3C. Capital Gains (`capital-gains`, Magenta `#c026d3`):**
  - Asset-class tabs (`Listed Equity & Equity MF (111A/112A)` | `Debt MF / Unlisted / Gold` | `Immovable Property (Land/Building, Sec 50C)` | `VDA / Crypto (115BBH)`).
  - Broker/CAMS/KFintech import status + trade-level ledger (`ISIN`, `Acquire Date`, `Sale Date`, `Units`, `Sale Value`, `Cost / 31-Jan-2018 FMV`, `Indexed/Unindexed`, `Gain`, `Source`).
  - **Inline Workings:**
    1. **Sec 112A ₹1,25,000 Exemption Meter** (live bar showing exemption consumed across equity LTCG).
    2. **31-Jan-2018 Grandfathering Working (Sec 55(2)(ac)):** Inline 3-step visual (`Step 1: Lower of FMV on 31-01-2018 & Full Value of Consideration` -> `Step 2: Higher of Actual Cost & Step 1` -> `Deemed Cost of Acquisition`).
    3. **AIS Duplicate Trade Resolver:** Side-by-side flag when AIS double-counts an off-market/corporate-action entry vs Zerodha Tax P&L, with 1-click `"Exclude duplicate (attach contract note)"`.
    4. **Sec 54 / 54EC / 54F Exemption Rollover** drawer.

- **3D. Business & Profession — PGBP (`business`, Teal `#0d9488`):**
  - **Mode Toggle:** `Presumptive (44AD / 44ADA / 44AE)` vs `Regular Books (Tally / P&L / 3CD)`. Plus **Form 10-IEA Regime Opt-Out Lock** alert (business taxpayers opting out of 115BAC(1A) face once-in-lifetime re-entry limits).
  - *Presumptive view:* Gross Receipts split (`Digital/Banking @ 6%` vs `Cash/Other @ 8%` for 44AD; `Gross Professional Receipts @ 50%` for 44ADA) with turnover threshold monitor & mandatory Books/Audit trigger warning if profit declared is lower than presumptive % and total income exceeds basic exemption.
  - *Regular Books view:* Summary bridge pulling Net Profit per P&L from `Books & 3CD` lens -> Add-backs (`Sec 36(1)(va)` late employee PF/ESI, `Sec 40(a)(ia)` 30% TDS default, `Sec 43B` unpaid statutory dues & `43B(h)` MSME >45-day payables, `Sec 37` personal/capital expenses) -> Deductions (`Sec 32` Income-tax Act WDV Depreciation Schedule vs Book Depreciation) -> Taxable PGBP.

- **3E. Other Sources (`other-sources`, Olive `#65a30d`):**
  - Category grid: Savings Bank Interest (links to 80TTA/80TTB), Fixed Deposit Interest (194A), Dividends (194) with **Quarterly Breakup Table** (Apr–Jun 15, Jun 16–Sep 15, Sep 16–Dec 15, Dec 16–Mar 15, Mar 16–31) required for Sec 234C interest proviso relief, IT Refund Interest (`244A`), Family Pension (`57(iia)`), Winnings (`115BB`/`115BBJ`).
  - Inline AIS Diff Alert (`"AIS reports ₹42,310 for SBI FD; Sheet has ₹40,000"` -> `[Accept AIS]` / `[Keep & Attach Interest Cert]`).

- **3F. Exempt Income & Clubbing (`exempt-clubbing`):**
  - **Schedule EI:** PPF/EPF exempt interest, Agricultural Income (explicitly flagged when >₹5,000 for partial integration rate-purpose calculation), Exempt Dividends/Allowances.
  - **Schedule SPI (Clubbing u/s 64):** Minor child income (`64(1A)` with auto ₹1,500/child exemption in Old Regime), Spouse/Daughter-in-law asset transfer income, with clubbed person's PAN & relationship.

### Module 4: Chapter VI-A Deductions & Loss Carry-Forward
- **Section IDs:** `deductions`, `losses`
- **Chapter VI-A Limit Meters (`deductions`):**
  - Visual capacity bars per statutory bucket:
    - `80C + 80CCC + 80CCD(1)` combined `₹1,50,000` cap meter (Old Regime only).
    - `80CCD(1B)` NPS `₹50,000` meter (Old Regime only).
    - `80CCD(2)` Employer NPS (`10%` Private / `14%` Govt-or-New-Regime rule note — **explicitly active in BOTH Old and New Regime**).
    - `80D` Health Insurance (`₹25k/₹50k` Self & Family + `₹25k/₹50k` Parents + Preventive Checkup ₹5k sub-cap).
    - `80G` Donations (with 100%/50% & qualifying-limit 10% of Adjusted GTI math + Donee PAN & Form 10BE ARN).
    - `80TTA` (₹10,000) / `80TTB` (₹50,000 Senior Citizen).
  - Every deduction carries `Evidence Status` (`Verified Doc` vs `Self-Declared — Awaited`).
- **Set-Off & Carry-Forward Losses (`losses`):**
  - **Current Year Loss Set-Off Matrix (CYLA — Sec 70/71):** Visual matrix showing how current-year HP loss, Business loss, STCL, and LTCL offset against eligible heads (enforcing statutory blocks: e.g. LTCL only against LTCG; Speculative only against Speculative; HP loss capped at ₹2L inter-head in Old, disallowed inter-head in New).
  - **Brought-Forward Losses (BFLA / CFL):** 8-year AY expiry grid (`AY 2018-19` … `AY 2025-26`) showing Original Filing Date (`139(1)` compliance check — belated return blocks carry-forward of business/CG losses!), Opening Balance, Set Off This Year, Closing Carry-Forward, and `"Confirmed from Prior-Year Roll-Forward"` badge.

### Module 5: Tax, Surcharge, Cess, 234A/B/C, Credits & "Explain Every Rupee" Waterfall
- **Section IDs:** `taxes-credits` (TDS, TCS & Challans), `tax-waterfall` (Tax, 234A/B/C & Explain Every Rupee)
- **Taxes Paid & Credits (`taxes-credits`):**
  - **TDS Salary (192)** tied to Form 16 Part A & 26AS.
  - **TDS Other than Salary (194A/194/194J/194C/194-IA)** & **TCS (206C)** with TAN, Deductor Name, Section, Gross Amount Paid, Tax Deducted, Claimed This Year vs Carried Forward (`Schedule TDS2` / Rule 37BA).
  - **Advance Tax & Self-Assessment Tax Challans:** Editable grid with `BSR Code (7 digits)`, `Date of Deposit`, `Challan Serial No (5 digits)`, `Amount`, and `OLTAS / 26AS Match Status`.
- **"Explain Every Rupee" Waterfall (`section:waterfall` & Global `Ctrl+E` Modal):**
  - Visual step-by-step waterfall bar + expandable statutory trace table:
    1. Gross Total Income (sum of 5 heads after CYLA/BFLA)
    2. Less Chapter VI-A Deductions -> **Total Income** (rounded u/s 288A to nearest ₹10)
    3. **Normal Slab Tax** (with exact slab-by-slab rows for Old vs New `115BAC(1A)`)
    4. **Special Rate Tax** (`111A @ 20%`, `112A @ 12.5% above ₹1.25L`, `112`, `115BBH`)
    5. **Less Rebate u/s 87A** (with Marginal Relief calculation if applicable)
    6. **Plus Surcharge** (10% / 15% / 25% / 37% with Marginal Relief working)
    7. **Plus 4% Health & Education Cess**
    8. **Plus Interest u/s 234A / 234B / 234C & Fee u/s 234F** (with month-by-month 1% calculation table and quarterly 15%/45%/75%/100% shortfall matrix for 234C; if dates/inputs are missing or engineering rule pack is unverified, displays `"Not Asserted — Interest Unverified"` per WF-001A P4-UI-01, never silent zero!)
    9. **Total Tax & Interest Liability** (rounded u/s 288B) minus **Verified Credits (TDS + TCS + Advance Tax + SAT)** = **Net Tax Payable / Refund Due**.
  - Each line displays its `Rule ID`, `Statutory Citation`, `Rule Release Code`, and `Approval Status` (`CA Approved` vs `Preview / Engineering`).

### Module 6: AIS / 26AS / TIS & Document Reconciliation Lens
- **Lens ID:** `reconcile` (`renderLens('reconcile', ...)`)
- **4-Source Comparison Header:** Shows last import timestamps and `"Since last import"` delta badge (`+2 new lines, 1 changed amount`) across **AIS**, **TIS**, **Form 26AS**, and **Form 16 / Broker Statements**.
- **Line-by-Line Exact-Paisa Matcher (aligned with `RECONCILIATION_SPECIFICATION.md`):**
  - Filter chips: `All (142)`, `Mismatched (2)`, `Missing in Return (3)`, `Missing in AIS (1)`, `Possible Duplicate (1)`, `Matched (135)`.
  - Each exception row displays: `TAN / Deductor` | `Section & Date` | `Return Value` | `AIS Value` | `26AS Value` | `Status Chip` | `Action`.
  - **Controlled Resolution Actions (`fact:confirm`):** `Accept AIS`, `Correct` (requires corrected decimal + >=5-char reason), `Reject / Dispute on AIS` (records `DISPUTED` feedback intent), or `Escalate to Reviewer`. Never silently overwrites entered schedules without explicit preparer action and audit event.
  - Bulk Action: `"Tick all exact matches (135)"` with instant progress bar update.

### Module 7: Books & 3CD Tax Audit Lens (Tally TB -> P&L / B/S -> 3CB/3CD)
- **Lens ID:** `books` (`renderLens('books', ...)`)
- **Top Sub-Navigation:** `Trial Balance & ITR Link` | `Trading & P&L` | `Balance Sheet` | `Form 3CB/3CD Clauses (44)`
- **TallyPrime Connector Import & Trial Balance Grid:**
  - Columns: `Ledger Name` | `Tally Group` | `Opening` | `Dr (₹)` | `Cr (₹)` | `Closing` | `ITR Schedule Link` | `Audit Flag`.
  - Filter toggle: `"Unmapped Ledgers Only (2)"` — highlights e.g. `Suspense Account ₹42,000` and `Director Loan ₹6,00,000` in Amber until mapped to an official Schedule BS / P&L line. Mapping persists per client so next year's Tally sync auto-maps 98%+ of ledgers.
  - **GST Cross-Check Signal:** Displays GSTR-1/3B vs Books Turnover variance badge strictly as a reconciliation prompt (never overriding Books turnover automatically).
- **Auto-Derived P&L & Balance Sheet:**
  - Live tie-out check bar: `TB Net Profit == P&L Net Profit` (`✓ Tied`) and `Total Assets == Capital + Liabilities` (`✓ Difference ₹0.00`).
- **Form 3CB / 3CD Clause Workbench:**
  - Progress tracker across the 44 statutory clauses (grouped: *Basic & Books 1–12*, *Income & Disallowances 13–25*, *43B / MSME / TDS 26–34*, *Loans/Deposits 269SS/T & Ratios 31–44*).
  - Dedicated inline helpers for **Clause 22 / Sec 43B(h)** (MSME >45-day unpaid creditor ageing), **Clause 31** (269SS/269T cash loan/deposit >₹20k check), and **Clause 34** (TDS deducted vs deposited reconciliation from 26AS/TRACES).
  - **Act 2025 Note:** Displays honest banner when viewing TY 2026-27 that Forms 3CA/3CB/3CD consolidate into **Form 26** under Rules 2026 (unreleased until schema verified).

### Module 8: Portal ITR Form Lens & Live Schema Error Locator
- **Lens ID:** `portal` (`renderLens('portal', ...)`)
- **Left Mini-Index of Official Schedules:** `Part A-GEN` (incl. Directorship, Unlisted Shares, `139(1)/(4)/(5)/(8A)`), `Schedule S`, `Schedule HP`, `Schedule CG`, `Schedule OS`, `Schedule VI-A`, `Schedule CYLA/BFLA`, `Schedule FSI/TR/FA` (Foreign Assets & Tax Credit), `Schedule AL` (Assets & Liabilities > ₹1 Cr), `Schedule TDS/IT`, `Part B-TI / B-TTI`, `Verification & Bank`.
- **Pinned Schema Provenance Header (R10):**
  - Displays pinned `Schema File` (e.g. `ITR-2_2026_Main_V1.2.json`), `Release Date`, `SHA-256` prefix, `Validation Spec Version`, and `Adapter Version`. Explicitly rejects `latest`.
- **Live AJV + Official Business Rule Error Locator:**
  - Top summary strip: `2 Blocking Schema Errors · 1 Business Warning · 14 Schedules Valid`.
  - Clicking any error (e.g., `Schedule HP: Tenant PAN required or Sec 24(b) lender PAN missing` or `Verification: No pre-validated refund bank account selected`) highlights the exact JSON path (`Form_ITR2.ScheduleHP.PropertyDetails[0].LenderPAN`) AND offers a `[Fix in Workbench →]` button that jumps straight to the offending field!

### Module 9: Maker-Checker Review, Payload-Hash Sign-Off & Manual JSON Export
- **Lens ID:** `review` (`renderLens('review', ...)`)
- **Diff-Only Reviewer Queue (from v4 evolution):**
  - Reviewer sees ONLY what requires judgement — no scrolling past 138 clean matched rows:
    1. **Reconciliation Exceptions Resolved** (with preparer's >=5-char reason and evidence link).
    2. **Year-over-Year Variance >= 25%** (`AY 2025-26` vs `AY 2026-27` side-by-side table).
    3. **Fired Validation & Audit Checks** (e.g., cash deposit >₹10L, MSME 43B(h) add-back).
  - Reviewer ticks each item (`5 of 5 verified`).
- **Immutable Payload-Hash Sign-Off Bar (R13, ADR-024/030):**
  - Displays `Calculation Run #`, `Input Snapshot Hash`, and `Return Package SHA-256` (`2c12b7dd...112d9176`).
  - Enforces **Maker ≠ Checker** (if current user prepared or substantively edited inputs, Approval button is disabled with explicit RBAC explanation) and **MFA Required** for `REVIEWER`/`PARTNER`.
  - Any subsequent edit invalidates the approval hash immediately (`"Approved v3 invalidated — re-review required"`).
- **Manual JSON Export & Filing Safety (R11, R14):**
  - Primary CTA: `"Download Official ITR JSON"` (active ONLY when schema validation passes AND `approvalStatus === 'APPROVED'` AND rule pack is CA-approved; otherwise clearly gated as `"Preview JSON — Not Approved for Filing"`).
  - Honest Disabled ERI Card: `"Direct ERI Portal Submission: Disabled (R11) — Awaiting Type-2 ERI authorisation, certificates, and sandbox approval. Submit exported JSON manually at incometax.gov.in and record Acknowledgement below."`
  - **Manual Filing Tracker (`POST /return-packages/{id}/filing-records`):** Uses exact database states (`NOT_SUBMITTED` -> `SUBMITTED` -> `VERIFICATION_PENDING` -> `VERIFIED` -> `PROCESSED` / `DEFECTIVE` / `REJECTED`) with Acknowledgement No. (15 digits), Filing Date, and e-Verification Method (Aadhaar OTP / EVC / DSC).

### Module 10: 143(1) Intimation & Notice Diff Workbench
- **Mode ID:** `notices` (`renderMode('notices', ...)`; also accessible inside `Client Return` -> `Review & Filing`)
- **Firm Notice Queue:** Lists active notices (`143(1) Intimation`, `139(9) Defective Return`, `148A Show Cause`, `245 Refund Adjustment`) sorted by **Statutory Days Remaining** progress bar (`4 days left` in Crimson, `22 days left` in Amber).
- **4-Column 143(1) Variance Diff Table:** `Schedule / Line Item` | `As Filed (ITR)` | `Processed u/s 143(1)` | `Variance (₹)`.
- **Root-Cause & Action Card:** Pinpoints exact adjustment (e.g. `"TDS Credit short by ₹7,700 — Deductor Q4 24Q/26Q revision pending"` or `"Sec 80C disallowed due to mismatch"`), lets CA mark `Agree (Pay Demand)` vs `Disagree (File 154 Rectification / Revised Return)`, and drafts a structured client/department response note.

### Module 11: Client Document-Request Portal Link (Preview)
- **Mode ID:** `client-portal` (`renderMode('client-portal', ...)`; launchable from `Waiting on Client` or `Evidence` card `"Preview Client Link"`)
- **372px Mobile Frame + Security Posture Copy:**
  - Shows exact zero-clutter checklist the taxpayer sees via short-lived scoped upload link (no password to remember; strict file-type/size malware scan before ingestion):
    - Completed items (`Home loan certificate — Done`)
    - Missing items only (`Rent receipts Feb–Mar — Tap to upload`, `80D premium receipt — Tap to upload`)
    - Single-number regime summary + `"Review & Confirm"` gate that unlocks only once missing items are uploaded.
  - Explicitly notes security requirements (short-lived signed URLs, firm-scoped token, R12 extraction review before computation).

### Module 12: Practice Ops, MIS, Billing & Statutory Registers
- **Mode ID:** `ops` (`renderMode('ops', ...)`)
- **4 Clean Sub-Tabs:**
  1. **Advance Tax Calendar:** Quarterly installment grid (`15 Jun 15%`, `15 Sep 45%`, `15 Dec 75%`, `15 Mar 100%`) across all business/HNI clients showing `Estimated Liability`, `Paid Till Date`, `Shortfall`, and `Challan Status`.
  2. **Billing & Fee Tracker:** Client-wise fee status (`Quoted`, `Billed`, `Collected`, `Outstanding`, `Invoice Ref`) — prevents unbilled advisory/3CD scope creep during peak season.
  3. **Statutory Registers:**
     - *ITR Filing Register* (AY, Form, Ack No, Filing Date, e-Verify Date, 143(1) Status)
     - *UDIN & Tax Audit Register* (tracks ICAI **60 tax audit limit per partner** with live partner meter `42 / 60 used`, UDIN, Form 3CB/3CD sign-off date)
  4. **Governance & Stage 0B Control Plane Link:** Live status indicator for Track A (`AY 2026-27 · Act 1961`) vs Track B (`TY 2026-27 · Act 2025`) rule-pack approvals, golden fixture counts, and OPS-001 backup readiness (mirroring `/control`).

---

## 6. Non-Negotiable R1–R15 UI/UX Enforcement Matrix

| Rule | UI / Prototype Manifestation |
|---|---|
| **R1 / R2** | Every computation line in `"Explain Every Rupee"` cites Act section, Rule/Finance Act, and Rule Release ID; missing sources show `LEGAL_SOURCE_REQUIRED` / `UNVERIFIED`, never guessed numbers. |
| **R3** | Left Rail Client Card & Setup visibly lock `AY 2026-27 (Act 1961 / Rules 1962)` separate from `TY 2026-27 (Act 2025 / Rules 2026)`. Switching frameworks never blends rates or forms. |
| **R4 / R5** | Tax computation never depends on ITR JSON field names; Portal ITR Form Lens is a pure read/validation mirror of the adapter output. |
| **R6** | All amounts use exact decimal arithmetic (`decimal.js` in production; integer-paise safe math in prototype) with Indian grouping (`en-IN`). |
| **R7 / R9** | Right Rail & Explain Modal display the active Rule Release status (`PREVIEW — Awaiting CA Sign-off` vs `RELEASED`). Unapproved releases never render as final statutory results. |
| **R10** | Portal Form & Export screen pins exact Schema ID, Version, SHA-256, and Validation Spec version; `latest` is forbidden. |
| **R11 / R14** | Direct ERI submission is visibly disabled with reason; filing is Manual JSON Download + Manual Acknowledgement Tracking only. |
| **R12** | OCR/AIS/26AS values arrive as **Proposals** (`Needs review` / `Extracted`) with source-page highlight until a human explicitly confirms them. |
| **R13** | Reviewer sign-off binds to SHA-256 payload hash; Maker ≠ Checker + MFA enforced; any edit invalidates approval. |
| **R15** | Client list views mask PAN by default (`ABCDE••••F`) with explicit reveal action; no DPDP compliance bloat; baseline confidentiality preserved. |

---

## 7. Interactive Prototype Implementation Contract (`docs/design/prototype/`)

To ensure zero drift between `index.html`, `styles.css`, `data.js`, `core.js` (`@prototype-shell`) and `modules.js` (`@prototype-modules`), both files share the following locked interface:

### 7.1 `window.TaxSuiteModules` Registry
`core.js` initializes `window.TaxSuiteModules` before `modules.js` executes:
```js
window.TaxSuiteModules = {
  modes: {},
  lenses: {},
  sections: {},
  registerMode(id, renderFn) { this.modes[id] = renderFn; },
  registerLens(id, renderFn) { this.lenses[id] = renderFn; },
  registerSection(id, renderFn) { this.sections[id] = renderFn; },
  renderMode(id, container, api) { return this.modes[id]?.(container, api); },
  renderLens(id, container, api) { return this.lenses[id]?.(container, api); },
  renderSection(id, container, api) { return this.sections[id]?.(container, api); }
};
```
*(If a unified `.register(key, fn)` helper is also provided for `mode:*` / `lens:*` / `section:*`, `core.js` routes both cleanly.)*

### 7.2 Required IDs Registered by `modules.js`
- **Top Modes (`renderMode`):** `'practice'`, `'notices'`, `'ops'`, `'client-portal'`
- **Client Lenses (`renderLens`):** `'reconcile'` (AIS/26AS/Docs), `'books'` (Tally TB, P&L, BS & 3CD), `'portal'` (ITR Form & Live Schema Error Locator), `'review'` (Maker-Checker Sign-Off & Manual JSON Export)
- **Client Sections (`renderSection` when `lens === 'comp'`):** `'assessee'`, `'filing'`, `'house-property'`, `'capital-gains'`, `'business'`, `'other-sources'`, `'exempt-clubbing'`, `'deductions'`, `'losses'`, `'taxes-credits'`, `'tax-waterfall'` (note: `'salary'` is rendered natively by `core.js` as the default workbench)

### 7.3 `window.TaxSuiteAPI` (aliased as `window.TaxSuiteApp`) Surface Exposed by `core.js`
- **State & Data:** `getState()`, `getClients()`, `getActiveClient()`, `getPracticeData()`
- **Deterministic Computation:** `computeClient(client)` / `computeClientTax(client, regime)` returning `{ old, new, active, recommendedRegime, savings }` with full slab, 111A/112A, 87A, surcharge, 4% cess, 234A/B/C, TDS/TCS/Advance Tax, net payable/refund, and trace array
- **Navigation & Mutations:** `navigate({ mode, lens, section, clientId })`, `setMode(mode)`, `selectClient(id, sec?)`, `setSection(sec)`, `setLens(lens)`, `toggleRegime(reg?)`, `setFramework(fw)`, `setFilterExceptions(bool)`, `openExplainModal(reg?)`, `bulkTickMatches(scope?)`, `updateClient(mutatorFn, auditMsg?)`, `toast(msg, tone?)`
- **Formatting & UI Helpers:** `fmtINR(n, showSymbol?)`, `fmtNum(n)`, `esc(str)`, `icon(name)`, `statusIcon(status)`

---

## 8. Production Migration Path (`apps/web` Next.js 16)

When promoting this blueprint into `apps/web`:
1. **Replace `apps/web/src/components/workspace-shell.tsx`** 2-column TOC with the 3-column Night Indigo Section Rail + 5-Lens Header + Right Consequence Rail (`300px`), consuming `@taxsuite/api-client` OpenAPI types only (no hand-written response shapes).
2. **Preserve `WF001A` Server Authority:** Unlike the standalone prototype which runs deterministic preview math in `core.js` so users can play with live edits offline, the production Next.js UI MUST keep calculation authoritative on the server (`POST /tax-cases/{id}/calculations`) and render `TaxComputationOutput` decimal strings directly (showing `"Not Asserted: Interest Unverified"` whenever `output.interest.status !== 'COMPUTED'`).
3. **Reuse Existing APIs:** `taxpayer-profile`, `income-items`, `capital-transactions`, `deductions`, `tax-credits`, `losses`, `elections`, `reconciliations`, `return-packages`, `filing-records`, and `/control-plane/*` with `If-Match` ETags and `Idempotency-Key` headers.
