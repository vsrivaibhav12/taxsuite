# SVMD TaxSuite — Single-Canvas Luxury Redesign Specification

**Document ID:** `03-single-canvas-luxury-redesign.md`  
**Role:** Design Director  
**Status:** Locked Design & Implementation Contract (`docs/design/prototype/`)  
**Target Resolution:** `1366×768` native baseline & `1440×900+` primary desktop, zero horizontal overflow  
**Predecessor Baseline:** [02-end-to-end-workspace-blueprint.md](file:///d:/Codes/Income%20Tax%20Tool/docs/design/02-end-to-end-workspace-blueprint.md)  
**Controlling Rules:** `AGENTS.md` (R1–R15), `SVMD_TaxSuite_Technical_Specification_v2.md`

---

## 1. Strategic Shift: From 5-Mode / 16-Sidebar Prototype to a Single Workflow Management Area

The v1 interactive prototype proved full statutory breadth across all 12 CA domains, but retained multi-page friction: a `228px` dark left sidebar with 4 top modes, 16 always-visible sections (showing `Business & 44AD`, `House Property`, and `Books & 3CD` even for pure salaried ITR-1 clients), a separate 5-lens navigation bar, and a bottom drawer.

This redesign collapses that fragmented chrome into **one continuous, high-craft Single Workflow Management Area** built around four explicit product decisions:

| Decision | Principle | Architectural Outcome |
|---|---|---|
| **A1** | **Single Continuous Sheet + Docked Evidence/AIS Split** | One vertically scrolling Winman-speed sheet with inline expandable workings, paired with a compact `56px` Top Command Bar, a `164px` contextual section anchor strip, a `312px` Live Consequence Rail, and a 1-click Evidence/AIS split-dock. |
| **A2** | **Inline Spreadsheet-Speed Entry** | Every numeric cell across all applicable heads is directly inline-editable (`click` -> edit -> `Tab`/`Enter` moves down the sheet). Paired with a **Natural Quick-Entry Command Bar** (`/` or `Ctrl+K`: `"80d 25000"`, `"rent 40k/mo"`) and 1-click `"Accept All AIS / Form 16 Matches"`. |
| **A3** | **Private-Bank / Linear-Craft Luxury Aesthetic** | Porcelain-alabaster canvas (`#f8f9fc`), pure white elevated sheets (`#ffffff`), deep obsidian-indigo ink/accent (`#0f172a` / `#131836`), razor-thin `1px` hairlines (`rgba(15, 23, 42, 0.08)`), generous breathing rhythm, `tabular-nums`, restrained jewel-tone status accents, and zero badge/pill-spam. |
| **A4** | **Contextual 1-Click Drawers & Conditional Sections** | Hide `Business & 3CD`, `House Property`, `Capital Gains`, and `Losses` unless applicable to the active client (or enabled via `+ Add head`). Open `Queue`, `AIS / Docs`, `Notices 143(1)`, `Tally TB & 3CD`, `Portal JSON`, `Review & Sign-Off`, `Explain`, and `Practice Ops` as instant 1-click drawers without leaving the active canvas. |

---

## 2. Visual Design System & Luxury Tokens

### 2.1 Color Architecture (`styles.css` `:root`)

The palette replaces heavy dark-rail contrast with calm, private-bank paper clarity:

| Token | Value | Role & Usage Discipline |
|---|---|---|
| `--bg` | `#f8f9fc` | Porcelain outer workspace canvas |
| `--paper` | `#ffffff` | Primary continuous sheet cards, sticky header, slide-over drawers |
| `--soft` | `#f3f5f9` | Table headers, secondary summary wells, hover states |
| `--soft2` | `#ebeef5` | Progress/limit meter tracks, inset wells |
| `--ink` | `#0f172a` | Deep obsidian primary headings, body text, and tabular numbers |
| `--ink2` | `#334155` | Secondary descriptions, statutory notes |
| `--muted` | `#64748b` | Column headers, section citations, helper metadata |
| `--faint` | `#94a3b8` | Placeholders, zero-amount rows, New-regime dimmed captions |
| `--line` | `rgba(15, 23, 42, 0.08)` | Razor-thin structural hairline borders on cards, rows, and rails |
| `--line2` | `rgba(15, 23, 42, 0.14)` | Interactive input outlines, control borders, active dividers |
| `--brand` | `#131836` | Deep obsidian-indigo for primary actions, active regime indicator, active drawer header |
| `--ind` | `#3730a3` | Interactive focus rings, active links, primary inline focus highlight |
| `--ind2` | `#312e81` | Hover state for indigo links and accent buttons |
| `--ind50` | `#eef2ff` | Active selection wash (selected regime card, quick-entry pulse, active anchor) |
| `--ind100` | `#e0e7ff` | Subtle hairline accent border for selected regime/focus state |

#### Restrained Jewel-Tone Status Accents (Zero Pill-Spam)
- **Emerald (`Confirmed / Matched / Refund / Valid`):** `--ok: #047857`, `--ok50: #ecfdf5`, `--okl: #a7f3d0`
- **Amber (`Needs Review / Mismatch / Proposal R12 / Preview R7`):** `--amb: #b45309`, `--amb50: #fffbeb`, `--ambl: #fde68a`
- **Crimson (`Blocking Schema Error / ERI Disabled R11`):** `--bad: #be123c`, `--bad50: #fff1f2`, `--badl: #fecdd3`

#### Five Statutory Income Head Accents
Used **exclusively** as a `3px` left accent bar on section headers or a `6px` dot in the slim left anchor strip—never as saturated card backgrounds:
- `--h-sal: #3730a3` (Salary — Indigo)
- `--h-biz: #0f766e` (Business & 3CD — Deep Teal)
- `--h-hp: #c2410c` (House Property — Terracotta)
- `--h-cg: #a21caf` (Capital Gains — Plum)
- `--h-oth: #4d7c0f` (Other Sources — Moss)

### 2.2 Typography Scale & Numeric Precision

Load **`Plus Jakarta Sans`** (with `'Geist'`, `'Inter'`, `system-ui` fallback) and **`JetBrains Mono`** (with `ui-monospace` fallback):

| Role | Family | Size / Line-Height | Weight & Tracking | Rules |
|---|---|---|---|---|
| **Client / Sheet Title** | `--font-sans` | `20px / 1.25` | `700`, `-0.025em` | Appears once in Assessee Header |
| **Section Heading** | `--font-sans` | `15px / 1.35` | `600`, `-0.015em` | Paired with `3px` head-color accent |
| **Card / Drawer Title** | `--font-sans` | `13.5px / 1.4` | `600`, `-0.01em` | Clean hairline bottom divider |
| **Sheet Table Cell / Body** | `--font-sans` | `13px / 1.45` | `400` / `500` | High readability at `1366×768` |
| **Table Column Header** | `--font-sans` | `11px / 1.3` | `600`, `+0.04em` | Uppercase muted (`--muted`) |
| **Financial Numerals** | `--font-sans` | `13px` (KPI `18px`, Hero `20px`) | `500`–`700`, `-0.015em` | `.num { font-variant-numeric: tabular-nums; white-space: nowrap; }` with `en-IN` grouping |
| **Identifiers & Citations** | `--font-mono` | `11.5px / 1.4` | `500` | PAN (masked in multi-client views), TAN, BSR/Challan, JSON paths, SHA-256 hashes |

### 2.3 Hairline Borders, Elevation & Spacing Rhythm

- **Radius:** `--radius-card: 12px` for sheet sections and rail cards; `--radius-sm: 8px` for inputs, buttons, and inline wells; `999px` strictly for compact status dots/drawer counters.
- **Shadow Hierarchy:**
  - `--sh-xs: 0 1px 2px rgba(15, 23, 42, 0.04);` (resting sheet section cards, inputs)
  - `--sh-sm: 0 4px 12px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.03);` (elevated dropdowns, active quick-entry autocomplete)
  - `--sh-drawer: -16px 0 44px rgba(15, 23, 42, 0.14);` (slide-over drawers)
- **Luxury Spacing Rhythm (`4px` base unit):**
  - Top Command Bar height: `56px` (`padding: 0 18px`, gap `12px`)
  - Sheet outer padding: `20px 24px 64px` (`gap: 18px` between section cards)
  - Card internal padding: `16px 20px` (header `12px 20px`)
  - Table row density: `38px` minimum row height (`7px 14px` cell padding) — fast Winman vertical scan without cramped overlap
  - Zero-Pill-Spam rule: Maximum **1 status indicator** (`16px` clean circle/check) per table row and **1 understated monospace source tag** (`Form 16`, `AIS`, `26AS`, `Tally`, `Rule`). Never repeat `AY 2026-27` or `Draft` inside every section card.

---

## 3. Single-Canvas Layout Geometry (`1366×768` & `1440×900`)

The shell is strictly viewport-locked (`height: 100vh; overflow: hidden`) so only the Continuous Return Sheet (and active drawer body) scrolls vertically, with **zero horizontal overflow** (`scrollWidth <= clientWidth`).

```
+---------------------------------------------------------------------------------------------------+
| TOP COMMAND BAR (56px, sticky #ffffff, 1px hairline bottom)                                       |
| [SVMD]  [A. Kumar · ABCDE••••F · ITR-1 · AY 2026-27 Act 1961 v]                                   |
|         [/ Quick-Entry or Jump: "80d 25000", "rent 40k/mo", "accept ais" ...          Ctrl+K]     |
|         [Queue · 214] [AIS / Docs (0)] [Notices · 7] [Portal JSON] [Review & Sign] [Ops]          |
+-------------------+-------------------------------------------------------+-----------------------+
| ANCHOR STRIP      | CONTINUOUS LUXURY RETURN SHEET                        | LIVE CONSEQUENCE RAIL |
| (164px, sticky)   | (minmax(0, 1fr) -> 890px @1366 / 964px @1440)         | (312px fixed)         |
|                   |                                                       |                       |
| Applicable Heads: | 1. Assessee & Filing Summary Strip (compact 1-line)   | [Old 88,400|New 89,700]|
| • Assessee        | 2. Salary & HRA Rule 2A (inline cells + Rule 2A bars) | Savings callout       |
| • Salary & HRA ●  |    + 1-click "Accept All AIS/F16" & "12/12 Confirmed" |                       |
| • Other Sources   | 3. [Conditional: House Property / CG / Business 3CD]  | Live Tax Waterfall    |
| • Chapter VI-A    | 4. Other Sources & Exempt                             | (click -> Explain)    |
| • Taxes & Credits | 5. Chapter VI-A Deductions (inline + limit meters)    | Net Refund / Payable  |
|                   | 6. Taxes Paid, TDS & Challan 280                      |                       |
| [+ Add head]      |                                                       | Readiness & R7/R11/   |
|                   | (Only applicable heads render! Zero irrelevant noise) | R13 Governance Strip  |
+-------------------+-------------------------------------------------------+-----------------------+
```

### 3.1 Exact Width Budgets

| Viewport / State | Left Anchor Strip | Center Return Sheet | Split Dock (`ais`) | Right Consequence Rail | Total Width |
|---|---|---|---|---|---|
| **`1366×768` Default** | `164px` | `890px` | `0px` (closed) | `312px` | `1366px` |
| **`1366×768` Split-Dock Open (`ais`)** | `0px` (auto-collapsed) | `646px` | `408px` (docked beside sheet) | `312px` | `1366px` |
| **`1440×900` Default** | `164px` | `964px` | `0px` (closed) | `312px` | `1440px` |
| **`1440×900` Split-Dock Open (`ais`)** | `0px` (auto-collapsed) | `708px` | `420px` (docked beside sheet) | `312px` | `1440px` |
| **`Wide Slide-Over` (`queue`, `books`, `notices`, `portal`, `review`, `ops`, `explain`)** | Underlying canvas stays mounted | Underlying canvas stays mounted | Overlays at `width: min(840px, calc(100vw - 64px))` (`z-index: 60`) | Underlying canvas stays mounted | `100vw` |
| **Narrow Tablet (`<1200px`)** | Collapses to `0px` (top pill toggle) | `minmax(0, 1fr)` | Slide-over overlay | Stacks cleanly below sheet | `100vw` |

### 3.2 Conditional Section Visibility (A4)
Client datasets carry explicit applicability flags (`client.applicability` + `client.enabledHeads`).
- **Pure Salaried Client (`A. Kumar`, ITR-1):** Renders **Assessee Strip**, **Salary & HRA**, **Other Sources**, **Chapter VI-A**, and **Taxes & Credits**. Hides `Business & 3CD`, `House Property`, `Capital Gains`, and `Losses` completely until enabled via `+ Add head` or Quick-Entry.
- **Investor / HNI Client (`Meera Deshmukh`, ITR-2):** Renders **House Property**, **Capital Gains (111A/112A + s.55(2)(ac) grandfathering)**, **Other Sources**, **Chapter VI-A**, **Losses**, and **Taxes & Credits**. Hides `Business & 3CD`.
- **Business / Tax Audit Client (`Suresh Traders`, ITR-3):** Renders **Business & PGBP (Presumptive / Regular + inline Tally TB ITR-Link + 1-click Full Tally/3CD Drawer)** alongside applicable personal heads.
- **Track B Client (`Rohan Iyer`, TY 2026-27 · Act 2025):** Renders explicit Act 2025 isolation banner (R3) and blocks statutory JSON export until notified TY 2026-27 schemas are verified (R10).

---

## 4. Click-Reduction Map (From 5–7 Clicks to 1–2 Clicks)

| Daily CA Workflow | Old Multi-Mode Prototype (Clicks) | Single-Canvas Luxury Redesign (Clicks) | Target Speed |
|---|---|---|---|
| **Update 80D / 80C / Basic / Rent** | `1` click section -> `2` click field -> `3` type -> `4` blur (`4+` clicks) | **1 action:** Press `/` -> type `80d 25000` -> `Enter` (or click cell directly on sheet & `Tab`) | `< 2 sec` |
| **Confirm 12/12 HRA & Accept Form 16** | `1` click Import Form 16 modal -> `2` click Confirm -> `3` close -> `4` click Confirm 12/12 (`4` clicks) | **1 click:** Inline `"Accept All AIS / F16 Matches"` or `"Mark 12/12 Confirmed"` button right on Salary card | `1 click` |
| **Compare Old vs New Regime & Inspect Tax** | `1` click regime card -> `2` click Explain -> `3` switch tab (`3` clicks) | **0–1 click:** Both regime totals live in Right Rail; `Alt+R` or 1 click toggles; click Waterfall -> `Explain` drawer | `1 click` |
| **Reconcile AIS vs Sheet Live** | `1` click AIS Lens -> loses sheet view -> `2` click back to Comp -> `3` edit cell (`4–5` clicks) | **1 click:** Top bar `AIS / Docs` opens **Split-Dock** beside the sheet; click `Accept` -> sheet cell updates live | `1 click` |
| **Fix Schema Error from Portal JSON** | `1` click Portal Lens -> `2` read JSON path -> `3` click Comp Lens -> `4` find section -> `5` find field (`5–6` clicks) | **2 clicks:** Top bar `Portal JSON` -> click `Jump to field` on error -> drawer closes, sheet scrolls & focuses exact input | `2 clicks` |
| **Switch Client from Season Queue** | `1` click Practice Queue mode -> `2` filter -> `3` click Open (`3–4` clicks) | **1 click:** Top Client Switcher dropdown (or `Queue · 214` drawer -> click any row) loads client onto sheet | `1 click` |
| **Review & Approve Return (R13 Hash)** | `1` click Review Lens -> `2..5` tick items -> `6` Approve (`6` clicks) | **2 clicks:** Top bar `Review & Sign` drawer -> review diff-only exceptions -> click `Approve & Lock Hash` | `2 clicks` |

---

## 5. Natural Quick-Entry & Command Bar Grammar (`/` or `Ctrl+K`)

The centered Top Command Bar input (`id="quick-cmd-input"`) accepts **both navigation/search queries and direct financial entry commands** in one unified field. Typing shows a live translucent preview chip (`e.g. "Set Sec 80D Medical Insurance -> ₹25,000 (Old Regime)"`) and pressing **`Enter`** executes immediately:

1. **Updates the underlying client data model** cleanly (`Math.round`, integer rupees / exact decimals per R6).
2. **Enables the head/deduction automatically** if hidden (e.g., typing `hp rent 30000/mo` enables `house-property`).
3. **Scrolls smoothly to the target section, flashes the modified cell (`--ind50` pulse for 900ms), invalidates any prior `R13` approval hash, logs an audit trail event, and recomputes the Right Rail live.**

### 5.1 Amount Shorthand Parser
- `25000` or `25,000` -> `25000`
- `25k` / `25K` -> `25000`
- `1.5l` / `1.5L` / `1.5lac` -> `150000`
- `1.2cr` -> `12000000`
- Suffix `/mo` or `/m` or `pm` -> multiplies parsed amount by `12` (e.g., `rent 40k/mo` -> `480000` annual rent, `monthlyRent = 40000`).

### 5.2 Supported Quick-Entry & Action Grammar

| Pattern | Example(s) | Effect |
|---|---|---|
| `basic <amt>` | `basic 900000`, `basic 9l` | Updates active employer Basic Salary (`17(1)`), marks edited, invalidates R13 hash |
| `da <amt>` | `da 120000` | Updates active employer Dearness Allowance (`17(1)`) |
| `hra <amt>` | `hra 360000` | Updates active employer HRA received (`10(13A)`) |
| `special <amt>` / `spec <amt>` | `special 150000` | Updates Special Allowance (`17(1)`) |
| `rent <amt>[/mo]` | `rent 45000/mo`, `rent 480000` | Updates HRA `rentPaidAnnual` (and `monthlyRent`) for Rule 2A live calculation |
| `80c <amt>` | `80c 150000`, `80c 1.5l` | Updates Chapter VI-A `80C` claimed amount |
| `80d <amt>` | `80d 25000`, `80d 25k` | Updates Chapter VI-A `80D` Medical Insurance claimed amount |
| `nps <amt>` / `80ccd1b <amt>` | `nps 50000`, `80ccd1b 50k` | Updates/adds `80CCD(1B)` NPS contribution |
| `80ccd2 <amt>` / `empnps <amt>` | `80ccd2 48000` | Updates/adds `80CCD(2)` Employer NPS (active in **both** Old & New Regime) |
| `80tta <amt>` / `80ttb <amt>` | `80tta 10000` | Updates savings interest deduction |
| `fd <amt>` / `sb <amt>` | `fd 18000`, `sb 12000` | Updates FD / Savings interest under Other Sources (`s.56`) |
| `tds <amt>` / `adv <amt>` | `adv 25000` | Updates Advance Tax / TDS credit line & logs audit entry |
| `accept ais` / `tick all` | `accept ais` | Runs `bulkTickMatches()` — confirms all exact AIS/Form 16 matches while preserving review exceptions |
| `old` / `new` | `old`, `new` | Switches active tax regime (`Alt+R`) and recomputes Right Rail |
| `explain` | `explain` | Opens `Explain Every Rupee` drawer |
| `queue` / `ais` / `books` / `notices` / `portal` / `review` / `ops` | `notices`, `portal` | Opens respective 1-click contextual drawer |
| `<client name or PAN>` | `meera`, `suresh`, `kumar`, `rohan` | Switches active client on the Single Canvas in 1 action |

### 5.3 Keyboard Shortcuts (Minimal-Mouse)
- `/` or `Ctrl+K` / `Cmd+K`: Focus Quick-Entry & Command Bar
- `Tab` / `Enter` inside any sheet cell: Commit value, recompute Right Rail, advance focus to next inline cell
- `Alt+R`: Toggle Old ↔ New Regime
- `Alt+E`: Open `Explain Every Rupee` drawer
- `Alt+A`: Toggle `AIS / Docs` Split-Dock
- `Alt+F`: Toggle Exceptions-Only filter on sheet
- `Esc`: Close active drawer / clear Quick-Entry bar

---

## 6. `window.TaxSuiteModules` & `window.TaxSuiteAPI` Contract

To keep `core.js` (`@canvas-shell`) and `modules.js` (`@drawer-modules`) decoupled with zero race conditions or selector collisions:

### 6.1 Module Registry (`core.js` initializes before `modules.js` executes)
```js
window.TaxSuiteModules = {
  sections: {},
  drawers: {},
  registerSection(id, renderFn) {
    this.sections[id] = renderFn;
  },
  registerDrawer(id, renderFn) {
    this.drawers[id] = renderFn;
  },
  register(key, renderFn) {
    if (typeof key !== 'string') return;
    if (key.startsWith('section:')) this.sections[key.slice(8)] = renderFn;
    else if (key.startsWith('drawer:')) this.drawers[key.slice(7)] = renderFn;
  }
};
```

### 6.2 Registered IDs (`modules.js`)
- **Conditional Inline Sheet Sections (`registerSection(id, container, api)`):**
  - Core renders natively: `'assessee'` (compact header strip) + `'salary'` (Salary & HRA Rule 2A inline table + workings).
  - `modules.js` registers:
    - `'house-property'` (`client.applicability.houseProperty`)
    - `'capital-gains'` (`client.applicability.capitalGains`)
    - `'business'` (`client.applicability.business`)
    - `'other-sources'` (`client.applicability.otherSources`)
    - `'exempt-clubbing'` (`client.applicability.exemptClubbing`)
    - `'deductions'` (`client.applicability.deductions`)
    - `'losses'` (`client.applicability.losses`)
    - `'taxes-credits'` (`always shown` at bottom of computation flow)
- **1-Click Contextual Drawers (`registerDrawer(id, container, api)`):**
  - `'ais'` — Renders in **`split` mode** beside the Continuous Return Sheet (AIS/26AS/TIS/Form 16 Evidence Dock).
  - `'queue'`, `'books'`, `'notices'`, `'portal'`, `'review'`, `'ops'`, `'explain'` — Render in **`wide` slide-over mode**.

### 6.3 Inline Field Addressing & Focus Contract
Every editable cell rendered by `core.js` or `modules.js` MUST expose:
```html
<input
  type="number"
  class="sheet-in num"
  data-field="via.80D"
  value="15000"
  aria-label="80D Health Insurance Premium"
>
```
When `Portal JSON` (`portal` drawer) clicks `Jump to field` on a schema error (e.g., `hp.0.lenderPan` or `bank.account` or `salary.hra.rent`), it invokes `api.focusField('hp.0.lenderPan')`, which:
1. Closes any wide slide-over drawer (`closeDrawer()`).
2. Enables/expands the owning section if needed.
3. Smoothly scrolls `[data-field="hp.0.lenderPan"]` into center view, focuses it, and applies `.flash-highlight` (`900ms` indigo ring pulse).

### 6.4 `window.TaxSuiteAPI` Surface (`core.js` -> `modules.js`)
- **State & Data:** `getState()`, `getClients()`, `getActiveClient()`, `getPracticeData()`, `getRulePack()`, `getPayloadHash(client)`
- **Deterministic Computation (R6/R8):** `computeClient(client)`, `computeClientTax(client, regime)`, `computeReadiness(client, comp)`
- **Navigation, Drawers & Focus:** `openDrawer(id, opts?)`, `closeDrawer()`, `selectClient(id)`, `scrollToSection(secId)`, `focusField(fieldKey)`, `enableHead(headId)`
- **State Mutations & Governance (R12/R13):** `setRegime(reg?)`, `setFramework(fw)`, `setFilterExceptions(bool?)`, `bulkTickMatches()`, `executeQuickCommand(rawStr)`, `invalidateApproval(client, reason)`, `updateClient(mutatorFn, auditAction, auditDetail)`, `addAuditEvent(clientId, actor, role, action, detail)`, `toast(msg, tone?)`, `renderAll()`
- **Formatting & UI Helpers:** `fmtINR(n, withSymbol?)`, `fmtNum(n)`, `maskPan(pan)`, `esc(str)`, `icon(name)`, `statusIcon(status)`

---

## 7. R1–R15 Honesty & Governance Guardrails in the Single Canvas

1. **R3 Framework Isolation:** Track A (`AY 2026-27 · Income-tax Act, 1961`) and Track B (`TY 2026-27 · Income-tax Act, 2025`) remain strictly isolated; switching clients or frameworks swaps the entire statutory rule context and never blends rates or forms.
2. **R7 / R9 Preview Honesty:** The Right Rail governance strip transparently labels engineering rule packs as `PREVIEW — Awaiting CA Sign-off` until approved against CA golden fixtures.
3. **R10 Schema Pinning:** `Portal JSON` drawer pins exact schema ID, release date, and SHA-256 hash; `latest` is explicitly rejected.
4. **R11 / R14 Filing Safety:** Direct ERI auto-submission remains visibly disabled with rationale; filing uses gated `Manual Official JSON Export` + manual 15-digit Acknowledgement tracking.
5. **R12 Proposal Discipline:** OCR extractions and client-uploaded documents enter strictly as `Needs review` proposals with snippet/confidence provenance until confirmed by a preparer.
6. **R13 Live Payload-Hash Invalidation:** Every inline cell edit or Quick-Entry mutation immediately recomputes the payload fingerprint and invalidates any prior reviewer approval (`"Approved hash invalidated — re-review required"`).
7. **R15 Confidentiality:** Multi-client lists (`Queue`, Top Client Switcher dropdown, Client Doc-Request preview) mask PAN (`ABCDE••••F`) by default.
