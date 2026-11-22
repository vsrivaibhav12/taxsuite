# Multi-year taxpayer data architecture — proposal

**Status:** architecture proposal only. No ledger, table or carry-forward rule is implemented, and
none may be until the legal sources and CA specifications exist (R1, R2, R7). **Date:** 22 November
2026.

## 1. Problem

An income-tax platform that only stores one year cannot answer the questions a real preparer asks:
what losses are available, what depreciation remains unabsorbed, what MAT/AMT credit is outstanding,
which elections bind later years, and what evidence supports each carried figure. Filing-adjacent
data must also survive an amended or revised prior-year return without silently rewriting history.

The current schema stores case-scoped income items, deductions, credits, elections and facts, plus
calculation runs and snapshots. It also stores case-scoped loss balances with an origin period, but
they are inert: no derivation, no link to the source return and not passed to the engine (see §10).
Nothing carries across years as a usable balance.

## 2. Principles

1. **Facts are year-scoped and effective-dated.** A figure belongs to one return of one tax year of
   one taxpayer. There is no mutable "current balance" column.
2. **Carry-forward is derived, never edited.** Brought-forward balances are computed by a pure
   function over approved prior returns (and, where law allows, prior adjustments). A preparer
   confirms a derivation; they do not type a brought-forward amount over it.
3. **Framework separation (R3).** AY 2026-27 (Act 1961) and TY 2026-27 (Act 2025) are separate
   sequences. A carry-forward chain may not jump frameworks unless a CA-approved transition rule
   says it does.
4. **Provenance is mandatory.** Every derived entry records its source return, source line, rule
   release id, derivation hash, actor and date.
5. **Approval binds bytes.** Once a return package is approved (R13), its output hash is frozen.
   Any later change supersedes it; the prior approved record remains immutable.
6. **No legal ordering by default.** Set-off order, expiry and eligible income heads are statute-
   driven. Until released parameters exist, the engine reports the ledger as "not computed".

## 3. Logical data model (proposal)

Existing tables stay. Proposed additions are all additive and RLS-scoped by firm and client.

| Entity | Purpose | Key relationships |
| --- | --- | --- |
| `taxpayer` | Stable identity across years (already effectively the client) | firm, client |
| `tax_year_return` | One return per taxpayer, framework and period | taxpayer, tax_period, case |
| `return_line` | A reported figure with head, schedule and line code | tax_year_return, rule release |
| `carry_forward_entry` | A derived balance available to later years | source return, entry type, amount (decimal string), expires after period, status |
| `carry_forward_derivation` | The computation that produced a `carry_forward_entry` set | source run id, engine version, rule release, input hash, output hash |
| `depreciation_block` | Block of assets with WDV and additions/disposals | taxpayer, block type, period |
| `tax_credit_carry_forward` | MAT/AMT and similar credit balances | taxpayer, credit type, origin period |
| `election_record` | An election and the years it binds | taxpayer or return, election code, value, validity |
| `return_package` | Approved export bundle and its hash | tax_year_return, snapshot, run, schema pin |

`carry_forward_entry` is append-only. A correction creates a new entry that supersedes the old one and
links to it; nothing is updated in place. Amounts are `numeric`/decimal strings, never floats.

## 4. Derivation flow

```
Approved prior return(s)
  → carry-forward derivation (pure, effective-dated, released rules)
  → proposed entries shown to the preparer with source and trace
  → preparer confirms (R12: derived is proposed until confirmed)
  → current-year computation consumes confirmed entries only
```

The derivation is deterministic: same inputs, same release, same output hash. It has no clock, network
or database access. The application layer persists the derivation record and entries.

## 5. What is law-dependent and therefore blocked

| Topic | What is needed before any code |
| --- | --- |
| Loss set-off order and eligible heads | Act sections and current-year rules, framework-specific |
| Loss expiry | Statutory time limits per loss type |
| Unabsorbed depreciation | Carry-forward conditions and limits |
| MAT/AMT credit | Computation, set-off order and expiry |
| Election validity across years | Which elections bind future years and how they are withdrawn |
| Framework transition | Act 2025 s. 536 savings and transaction-specific transition |

Each row is a `LEGAL_SOURCE_REQUIRED` research item; none may be encoded as a default.

## 6. Engineering sequence (when authorised)

1. **Read-only continuity view.** Show prior approved returns for a taxpayer with their hashes and
   years; no derivation. Low risk, useful immediately.
2. **Derivation engine behind a released parameter set.** Pure functions plus trace; synthetic tests
   only until CA fixtures exist.
3. **Confirmation UI.** Preparer accepts or rejects each proposed entry; rejection is recorded with a
   reason, not silently dropped.
4. **Current-year consumption.** Engine consumes confirmed entries; missing entries become an explicit
   blocker, never an implicit zero.
5. **Amendment handling.** A superseding prior return invalidates dependent derivations; downstream
   returns are flagged for review rather than auto-recomputed.

## 7. Migration strategy

- Additive migrations only; no backfill is possible or desirable before any return exists.
- New tables carry firm/client/period foreign keys and forced RLS from the first migration, following
  the existing pattern.
- Version every derivation with engine version, rule release id and input/output hashes so a release
  change is visible as a new derivation, not a silent difference.
- No denormalised "balance" columns; views may cache, but the ledger remains the source.
- Schema migrations are numbered after `008` and reviewed like any other; the embedded PostgreSQL
  harness must prove RLS and append-only behaviour.

## 8. Risks and open questions

- **Revised/amended returns**: how does an amended prior year propagate? Proposal: flag, do not
  auto-recompute.
- **Framework split**: a chain that crosses AY 2026-27 and TY 2026-27 needs a CA-approved bridge.
- **Data volume**: one row per line per year is acceptable for a CA firm; a ledger is not a data
  warehouse.
- **Identity**: PAN is encrypted and fingerprinted, not a lookup key in plain text; linkage uses the
  client id.
- **Who may confirm a derivation**: preparer confirms, reviewer approves the return; the derivation
  itself is not a maker-checker object unless the owner wants it to be.

## 9. Explicit non-goals

No ledger implementation, no set-off computation, no MAT/AMT calculation, no depreciation engine and
no cross-year UI in this cycle. This document exists so the schema and APIs are not designed in a way
that forecloses these capabilities.

## 10. Boundary the preparer workspace must respect (audit of 23 November 2026)

The workspace design was audited against the current schema, OpenAPI and application service. These
facts constrain Phase 2:

1. **One case is one return of one period.** Income items, deductions, credits, elections, facts,
   snapshots, runs and loss balances are all keyed by `case_id`; the case carries `periodCode` and
   `framework`. Nothing about a single year needs a new table.
2. **The taxpayer is the client, not a new entity.** Identity, residence and representative status
   live on the client-level taxpayer profile (`/clients/{clientId}/taxpayer-profile`). A second
   `taxpayer` table would duplicate identity and split RLS; the proposal therefore reuses the client.
3. **Loss balances already exist, but are inert.** `/tax-cases/{caseId}/losses` stores
   `lossHeadCode`, `lossTypeCode`, `originPeriodCode`, opening/utilised/closing amounts, an expiry
   date and a `verifiedStatus`, versioned per record. `ComputationService` currently passes
   `losses: []` to the engine, so nothing reads them; they are recorded inputs with no derivation and
   no link to the source return.
4. **No cross-year query exists.** Every list endpoint is case-scoped. A continuity view needs a
   client + period query that does not exist yet.
5. **Elections are already period-scoped.** `TaxElection` stores `caseId`, `clientId`,
   `taxPeriodId` and optional confirmation metadata, so "an election that binds later years" is a
   derivation over these rows, not a new election store.

Consequences for Phase 2:

- The workspace must not offer a "brought forward" input. A future brought-forward figure is derived
  and confirmed separately.
- Free-text `details` on income items and credits must not become a hiding place for carry-forward
  claims; those belong in the ledger when it exists.
- No client-level tax amount may be stored; the Basic information screen is identity only.

## 11. Reconciling the proposal with what already exists

| Proposed entity | Existing equivalent | Recommendation |
| --- | --- | --- |
| `taxpayer` | `client` + client taxpayer profile | Do not add. Use the client id as linkage; keep profile client-level. |
| `tax_year_return` | `tax_case` (+ `case_setup`, period, framework) | Do not add a parallel return table. A "return" is the case; add columns only if a real gap appears. |
| `carry_forward_entry` | `loss_balances` (case-scoped, inert) | One writable truth. Either extend `loss_balances` with source return/derivation/confirmation fields, or introduce `carry_forward_entry` and migrate `loss_balances` into it in one migration with a compatibility read path. Do not leave both writable. |
| `carry_forward_derivation` | none | Needed: source run id, engine version, release, input/output hashes, actor, date. |
| `depreciation_block` | none | Needed only when PGBP is in scope; blocked on law. |
| `tax_credit_carry_forward` | `tax_credits` only (year-scoped credits, no MAT/AMT) | Defer; do not overload `tax_credits`. |
| `election_record` | `tax_elections` (period-scoped) | Reuse; add derivation only if an election must bind later years. |
| `return_package` | none | Needed for export; see the export design. |

## 12. Data-model implications for the current phase

- **Do not denormalise.** No `brought_forward_loss` column, no cached "available credit" on the
  client or case. If a display needs a total, compute it from rows in the application layer.
- **Origin period is already recorded** on loss balances; every future derivation must key on it so
  a revised prior year can be traced.
- **Decimal discipline** (R6) extends to any ledger amount: `numeric` in PostgreSQL, decimal strings
  at API boundaries, no floats.
- **Append-only where history matters.** If `loss_balances` gains a derivation, a correction creates a
  new row linked to the superseded one; the approved prior return is never edited.
- **RLS from the first migration.** Any new table carries firm/client keys and forced RLS, proven by
  the embedded harness.

## 13. Unresolved decisions

| ID | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| M1 | Storage shape for carry-forward | Extend `loss_balances`, or new `carry_forward_entry` + migration | New table with a one-way migration, because loss balances lack derivation, linkage and confirmation fields; keep the endpoint path for compatibility. |
| M2 | When does derivation start | After first approved prior-year return, or import opening balances | Derivation from approved prior returns only; no typed opening balances except a CA-approved migration record. |
| M3 | Amendment propagation | Auto-recompute downstream, or flag only | Flag only; a superseding return invalidates dependent derivations and queues review. |
| M4 | Framework bridge | Block cross-framework chains, or allow with a transition rule | Block until a CA-approved transition rule exists (R3). |
| M5 | Confirmation object | Preparer confirms entries, or reviewer approves the derivation | Preparer confirms each entry; reviewer approval stays on the return package. |
| M6 | Identity for linkage | Client id, or PAN fingerprint | Client id only; PAN stays encrypted and is never a query key. |

All six are architecture decisions, not tax rules. None authorises code in this cycle.
