# Wave 2B — deterministic tax computation engine

Status: implemented 21 November 2026, **not accepted as verified tax law**. All
executable parameters are synthetic (`ENGINE-TEST-NON-STATUTORY`). No AY 2026-27
statutory release exists yet; see `docs/WAVE2_RULE_RELEASES.md` and section 9.

## 1. Contract

- Entry point: `computeTaxCase(request: TaxEngineRequest): TaxComputationOutput`
  in `packages/tax-engine/src/compute.ts`.
- `TaxEngineRequest` = confirmed `TaxCaseInput` snapshot + `RuleBundle` +
  `engineVersion` + caller-supplied `computedAt`. The engine reads no clock,
  database, network or filesystem (R6).
- `RuleBundle` = release reference, parameters, per-parameter citations and
  source references. A parameter without a citation is a blocker, not a default.
- Money is decimal only. Parameters are plain decimal strings; the engine uses a
  private decimal.js constructor (precision 40, HALF_UP) and returns decimal
  strings at scale 2. No IEEE-754 value ever touches a tax amount.
- Rule effectiveness is tested against the case's `periodEnd`, never against
  `computedAt` or wall-clock time.
- Any blocker throws `ComputationBlockedError` carrying every issue; there is no
  partial result. Non-blocking findings are returned in `warnings`.

## 2. Module order

| Stage | Module | Function |
| --- | --- | --- |
| Snapshot completeness | `compute.ts` | `reportSnapshotGaps`, `isConfirmedSnapshot` |
| Regime list | `compute.ts` + parameters | `REGIME.COMPARISON_CODES` |
| Salary | `computation/salary.ts` | `computeSalaryIncome` |
| Other sources | `computation/other-sources.ts` | `computeOtherSourcesIncome` |
| Chapter VI-A deductions | `computation/deductions.ts` | `computeDeductions` |
| Slabs and rates | `computation/slabs.ts` | `readSlabs`, `readBands`, `taxForBands`, `computeSlabTax` |
| Rebate | `computation/rebate.ts` | `computeRebate` |
| Surcharge and marginal relief (relief anchored to the total payable at each threshold under the band below) | `computation/surcharge.ts` | `computeSurcharge` |
| Cess | `computation/cess.ts` | `computeCess` |
| Interest | `computation/interest.ts` | `computeInterest` |
| Statutory rounding | `computation/rounding.ts` | `readRoundingPolicies`, `roundAtStage` |
| TDS/TCS/advance/self-assessment credits | `computation/credits.ts` | `applyTaxCredits` |
| Regime election and result | `compute.ts` | `resolveRegime` |

Each regime is computed independently for comparison. **The applied regime is a
legal conclusion, not the lower liability.** `resolveRegime` reads the regime
election recorded on the case and in the `REGIME_PREFERENCE` election, maps it
through the release's `REGIME.ELECTIONS` definition, evaluates the release's
`eligibilityFacts` against the case facts, and otherwise applies
`REGIME.DEFAULT_CODE`. A contradictory election, an unknown election value or an
unresolved/ineligible election blocks FINAL; PREVIEW records the same finding as
a `PREVIEW_*` warning and computes with the recorded intent or the default.
When the applied regime is not the cheapest, the engine warns with
`REGIME_APPLIED_NOT_LOWEST` instead of overriding the election. The
`REGIME.ELECTION` trace line records the sources, mapping, eligibility outcome
and default. The election code, value mapping and eligibility conditions are
release data; none is hardcoded in the engine.

> Engineering note: `ENGINE-TEST-NON-STATUTORY` carries synthetic regime
> parameters (`REGIME.DEFAULT_CODE = NEW`, no eligibility conditions). A
> statutory release must supply CA-approved default, mapping and eligibility
> parameters before this path can produce a statutory result.

## 3. Parameter contract

Codes are the interface between a release and the engine. Every one requires an
effective date and citation in the release envelope.

| Code | Kind | Used by |
| --- | --- | --- |
| `REGIME.COMPARISON_CODES` | string list | orchestrator; must be non-empty and unique |
| `REGIME.DEFAULT_CODE` | string | regime applied when no election is recorded |
| `REGIME.ELECTIONS` | object list `{electionCode, values[{selectedValue, regimeCode, eligibilityFacts}]}` | election → regime mapping and eligibility requirements |
| `SALARY.STANDARD_DEDUCTION.<regime>` | decimal | salary |
| `SALARY.PROFESSIONAL_TAX_CAP` | decimal | salary |
| `TAX.SLABS.<regime>` | object list `{from,to,rate}` | slabs; must be contiguous from 0 with one open-ended band |
| `REBATE.<regime>.THRESHOLD` / `.MAX_AMOUNT` / `.MARGINAL_RELIEF` | decimal / decimal / boolean | rebate |
| `SURCHARGE.BANDS.<regime>` | object list `{from,to,rate}` | surcharge |
| `SURCHARGE.MARGINAL_RELIEF` | boolean | surcharge |
| `CESS.RATE` | decimal | cess |
| `DEDUCTION.ALLOWED.<regime>` | string list | deductions; codes absent here are never allowed |
| `DEDUCTION.<CODE>.CAP` | decimal | deductions |
| `DEDUCTION.<CODE>.BASE` | string (`BANK_INTEREST`) | deductions; caps the base instead of the claim |
| `CREDITS.APPLIED_TYPES` | string list | credits; unlisted credit types are not applied |
| `CREDITS.REFUND_EXCESS` | boolean | credits; false turns an excess into a warning |
| `INTEREST.PROVISIONS` | object list (see below) | interest; absent is a blocked state, not zero |
| `ROUNDING.POLICIES` | object list (see below) | stage rounding; absent means no statutory rounding |

Rules of the reader (`RuleParameterReader`):

- missing → `MISSING_RULE_PARAMETER`; uncited → `UNSOURCED_RULE_PARAMETER`;
  outside its effective window → `PARAMETER_NOT_EFFECTIVE`; malformed value →
  `INVALID_RULE_PARAMETER`. All are blockers.
- `has(code)` distinguishes "parameter absent" from "parameter present but
  zero", so optional features (surcharge bands) can be omitted without masking
  a missing required value.

### Interest instruction contract

`INTEREST.PROVISIONS` is a list of instructions. Each instruction carries the
legal rule, never a taxpayer amount or month count:

| Field | Meaning |
| --- | --- |
| `code` / `label` | component identifier and reviewer label |
| `trigger` | `LATE_FILING`, `TAX_SHORTFALL` or `INSTALMENT_SHORTFALL` |
| `ratePerMonth` | decimal rate applied per counted month |
| `baseMethodology` | `TAX_LESS_PREPAID_BY_DUE_DATE` or `GROSS_TAX` |
| `monthCounting` | `PART_MONTH_AS_FULL` or `WHOLE_MONTHS` |
| `minimumBase` / `minimumInterest` | released thresholds; below either, the component is zero |
| `instalments` | required only for `INSTALMENT_SHORTFALL`: `{dueDate, cumulativePercent}` |
| `legalProvision` / `sourceId` | named provision and archived source |
| `effectiveFrom` / `effectiveTo` | instruction window, tested against the case period end |

The snapshot supplies `ITR_DUE_DATE`, `ITR_FILING_DATE`, the tax before interest
and dated credits (`TDS`/`TCS` are always prepaid; `ADVANCE_TAX` and
`SELF_ASSESSMENT_TAX` count only when paid on or before the relevant date). The
engine never reads a clock. A missing/ineffective/empty instruction yields
`MISSING_RULE` or `NOT_COMPUTED`; a missing date or undated advance payment
yields `MISSING_FACTS`; only a complete computation asserts a total. Section
234A/234B/234C and the Income-tax Act, 2025 equivalents remain separate
instructions; no generic formula merges them (R3).

**A missing interest amount is never zero in the liability.** When the overall
interest status is not `COMPUTED`, the output omits `grossTaxLiability`,
`taxCreditsAllowed` and `netPayableOrRefund`, records `INTEREST_UNVERIFIED`, and
the `TAX.GROSS_LIABILITY`/`PAYABLE.OR_REFUND` trace lines carry no amount. FINAL
already blocks on the underlying interest gap; PREVIEW publishes the partial
computation labelled `NOT A TAX RESULT`.

The interest architecture and the CA specification draft are in
`docs/reviews/INTEREST_ARCHITECTURE_REVIEW_2026-11-22.md` and
`docs/reviews/INTEREST_SPECIFICATION_FOR_CA_2026-11-22.md`. The generic
instruction model is not a verified statutory calculation: provision-specific
modules require the CA-approved specification and golden cases first.

### Rounding policy contract

`ROUNDING.POLICIES` is optional. Each policy is versioned and names the stage,
scope, arithmetic and approval evidence:

| Field | Meaning |
| --- | --- |
| `policyId` / `policyVersion` | stable identity and positive revision number |
| `targetStage` | `TOTAL_INCOME`, `TAX_PAYABLE` (per regime, before interest/credits), `REFUND_OR_PAYABLE` or `INTEREST_BASE` |
| `framework` / `periodCode` | must equal the case framework and period; mixing is rejected (R3) |
| `unit` | positive decimal increment in rupees, for example `"10"` or `"100"` |
| `method` | `HALF_UP`, `HALF_EVEN`, `DOWN`, `UP`, `CEIL` or `FLOOR` |
| `paiseTreatment` | `INCLUDED` (paise participate) or `DISCARDED` (truncate paise toward zero first) |
| `legalProvision` / `sourceId` | the controlling provision and archived source |
| `effectiveFrom` / `effectiveTo` | policy window, tested against the case period end |
| `caApproval` | `APPROVED` with `approvedBy`, `approvedOn` and `evidenceRef` naming the signed expected results |

At most one policy per stage is allowed. Computation stays at full decimal
precision; a policy rounds only its named stage, and output serialization at
scale 2 remains a separate presentation step that no policy changes. A missing
legal source, ineffective window or pending/incomplete CA approval means the
policy is never applied: FINAL blocks, PREVIEW records `PREVIEW_ROUNDING_*` and
computes without it. No statutory policy is shipped, because the 1961 Act
§§288A/288B sources are blocked and the 2025 Act §516, Rule 119A (1962 Rules)
and Rules 2026 interest-base rounding instructions are not yet archived or
CA-verified (`LEGAL_SOURCE_REQUIRED`).

## 4. Traceability (R8)

Every computed amount emits a trace line with amount, method, explanation,
source parameter codes and source fact ids where applicable:

`SALARY.GROSS`, `SALARY.STANDARD_DEDUCTION`, `SALARY.PROFESSIONAL_TAX`,
`SALARY.INCOME`, `OTHER_SOURCES.TAXABLE`, `OTHER_SOURCES.EXEMPT`,
`GTI.<regime>`, `DEDUCTIONS.<CODE>`, `DEDUCTIONS.TOTAL`, `TOTAL_INCOME.<regime>`,
`TAX.SLAB.<regime>.<n>`, `TAX.SLAB_TOTAL.<regime>`, `REBATE.<regime>`,
`SURCHARGE.<regime>`, `CESS`, `INTEREST.<code>`, `INTEREST.TOTAL`,
`INTEREST.NOT_COMPUTED`, `ROUNDING.<stage>`, `CREDITS.<TYPE>`, `CREDITS.APPLIED`,
`REGIME.ELECTION`, `REGIME.COMPARISON`, `TAX.GROSS_LIABILITY`, `PAYABLE.OR_REFUND`.

A trace line is produced even for an explicit zero (for example a regime with no
rebate parameter), so a reviewer can see that the step ran.

## 5. Blocker and warning codes

Blockers: `RELEASE_NOT_APPROVED`, `INVALID_COMPUTED_AT`, `MISSING_REGIME_CODES`,
`DUPLICATE_REGIME_CODE`, `UNKNOWN_REGIME`, `UNSUPPORTED_INCOME_HEAD`,
`CAPITAL_GAINS_UNSUPPORTED`, `LOSSES_UNSUPPORTED`, `NEGATIVE_TAXABLE_INCOME`,
`INVALID_INPUT_AMOUNT`, `SALARY_EXEMPTION_UNSUPPORTED`, `MISSING_RULE_PARAMETER`,
`UNSOURCED_RULE_PARAMETER`, `PARAMETER_NOT_EFFECTIVE`,
`INVALID_RULE_PARAMETER`, `MISSING_SLABS`, `INVALID_SLAB`, `MISSING_BANDS`,
`INVALID_DEDUCTION_APPROVAL`, `INTEREST_RULE_MISSING`,
`INTEREST_NOT_COMPUTED`, `INTEREST_FACT_MISSING`,
`INVALID_INTEREST_INSTRUCTION`, `INTEREST_INSTRUCTION_NOT_EFFECTIVE`,
`INVALID_ROUNDING_POLICY`, `ROUNDING_FRAMEWORK_MISMATCH`,
`ROUNDING_PERIOD_MISMATCH`, `ROUNDING_POLICY_NOT_EFFECTIVE`,
`ROUNDING_POLICY_NOT_APPROVED`, `DUPLICATE_ROUNDING_POLICY`,
`REGIME_ELECTION_UNKNOWN`, `REGIME_ELECTION_CONFLICT`,
`REGIME_ELECTION_INELIGIBLE`, `REGIME_ELIGIBILITY_UNRESOLVED`,
`UNKNOWN_DEFAULT_REGIME`, `MULTIPLE_EMPLOYERS_UNSUPPORTED`, `SALARY_EXEMPTION_CLAIM_RECORD_ONLY`,
`LOSSES_UNSUPPORTED`, plus the R12 confirmation blockers below.

Warnings/info: `EXEMPT_INCOME_IGNORED`, `ELECTIONS_NOT_APPLIED`,
`PROFESSIONAL_TAX_CAPPED`, `DEDUCTION_NOT_ALLOWED`,
`DEDUCTION_UNSUPPORTED`, `DEDUCTIONS_EXCEED_GTI`, `CREDIT_TYPE_NOT_APPLIED`,
`CREDIT_RECONCILIATION_DIFFERENCE`, `CREDIT_EXCESS_NOT_REFUNDED`,
`REGIME_APPLIED_NOT_LOWEST`, `INTEREST_UNVERIFIED`, `REFUND_DUE`, plus the
`PREVIEW_*` codes below.

The distinction is deliberate: only a FINAL computation can be reviewed as a
filing result; a blocker cannot produce a number at all.

### Computation modes and R12

Every request declares `mode` (`FINAL` or `PREVIEW`) and the frozen
`snapshot` (`id`, `sha256`, `confirmed`). The output records the mode and
snapshot hash, and only a FINAL output has no disclaimer.

- `FINAL` requires a confirmed case, a snapshot frozen from confirmed inputs,
  a lowercase SHA-256 digest, only `CONFIRMED` facts, and only `SUPPORTED` or
  `NOT_REQUIRED` deduction evidence. Otherwise it blocks with
  `CASE_NOT_CONFIRMED`, `SNAPSHOT_NOT_CONFIRMED`, `SNAPSHOT_REQUIRED`,
  `INVALID_SNAPSHOT_ID`, `INVALID_SNAPSHOT_HASH`, `FACT_NOT_CONFIRMED`,
  `FACT_DISPUTED`, `FACT_REJECTED_OR_SUPERSEDED`,
  `DEDUCTION_EVIDENCE_UNRESOLVED` or `INVALID_COMPUTATION_MODE`. Structural
  gaps (unsupported heads, capital gains, losses) block in both modes because
  no arithmetic can be produced for them.
- `PREVIEW` still calculates with provisional data, but the same gaps become
  `PREVIEW_*` warnings and the output carries `computationMode: PREVIEW` and
  `disclaimer: NOT A TAX RESULT`. It cannot be approved, cannot generate a
  return package, and `isFinalResult()` returns false; changing the mode field
  alone does not remove the disclaimer.

The trace begins with `COMPUTATION.MODE`, which names the mode and snapshot
digest, so a persisted trace shows which basis produced the numbers.

## 6. Determinism

- Same snapshot + same release + same engine version + same `computedAt` yields
  byte-identical output; the regression test asserts this.
- No global `Decimal.set()`; the private constructor is cloned in `money.ts`.
- `assertEngineCompatibility` rejects a release whose `engine_compatibility`
  range does not admit the engine version (`^`, `~`, comparators supported).

## 7. Tests

`packages/tax-engine/src/**/*.spec.ts` covers each module's boundaries and
exceptions (negative amounts, cap interaction, slab contiguity, marginal relief,
credit excess, missing/uncited/stale parameters, framework mixing, tie-break).
`interest.spec.ts` covers missing rules, missing dates, undated advance-tax
payments, late filing, dated shortfalls, instalment shortfalls with a deferred
payment, an ineffective instruction and determinism across repeated runs.
`rounding.spec.ts` covers absent policies, CA approval gates, framework/period
mismatches, ineffective and duplicate policies, half-unit and paise boundaries,
hundred-rupee interest bases, and each stage's effect on the final result.
`compute.confirmation.spec.ts` covers confirmed, unconfirmed, proposed,
disputed, rejected/superseded, incomplete and missing-snapshot cases, plus the
preview disclaimer and non-promotion rule.
`packages/tax-rules/src/release-validation.spec.ts` covers the envelope, hash and
approval gates, and `compareReleases`.

`packages/tax-engine/src/computation/engine-synthetic-001.fixture.json` is an
engineering regression fixture: salary 12,00,000 with professional tax 2,400,
bank interest 50,000, 80C/80D/80TTA, TDS 1,00,000, computed under synthetic
parameters. Its period is recorded as `SYNTHETIC_NO_STATUTORY_PERIOD` and its
framework as `SYNTHETIC_NO_STATUTORY_FRAMEWORK`; `statutoryPeriod` is null. The
engine request uses a nominal routing envelope only because the engine requires
a framework/period pair, not because any law applies to the figures. Expected
values are hand-derived from the printed parameters (see the fixture's
`derivation` field) and assert both regimes. The fixture is permanently
`promotable: false`, `goldenFixtureEligible: false` and `releaseEligible: false`;
it is explicitly **not** a golden case, cannot approve a release, and cannot
satisfy R9.

## 8. Deliberate limitations

- House property, capital gains, business/professional income, loss set-off,
  elections and exempt-allowance computation are blocked, not approximated.
- Salary uses one gross figure with a standard deduction and professional tax;
  employer-wise exemption detail is not yet modelled (`SALARY_EXEMPTION_UNSUPPORTED`).
- Special-rate income is always zero until a special-rate rule release exists.
- Interest arithmetic is implemented, but no statutory interest release exists:
  no rate, trigger, threshold or Act 2025 section/Rule mapping has been
  CA-verified, so every instruction in use is synthetic. Section 234A/B/C
  (Act 1961) and the Act 2025 provisions must remain separate releases with
  their own archived sources and effective dates (R1, R2, R3).
- Rounding infrastructure is implemented, but no statutory rounding policy is
  shipped. Act 1961 §§288A/288B are listed as `BLOCKED_ACCESS` in the ITR-1
  source matrix; Act 2025 §516, Rule 119A (1962 Rules) and Rules 2026
  interest-base rounding have not been archived or CA-approved. Until those
  exist, a policy that claims statutory effect must not enter a release; see
  `LEGAL_SOURCE_REQUIRED` research tickets in the source register.
- No ITR serialization lives here: the domain output is independent of any form
  schema (R5). The ITR-1 adapter is a separate package created only after the
  schema/validation evidence and CA approval required by the Wave 2 directive.

## 9. Acceptance status

The engine meets the engineering half of the Wave 2 milestone: deterministic,
traced, decimal-exact, blocked on missing rule data. It does **not** yet meet the
tax-law half: no CA-approved AY 2026-27 release, no archived statutory source
bytes, and no CA-approved golden case (`GOLD-AY2026-ITR-1-001` is reserved and
awaiting CA intake). Until those exist, no computed number may be presented as a
verified tax result.

## 10. Application integration (Wave 2 remediation P3)

The engine is reachable only from an authorised, confirmed case. A run is never
computed from draft or partially confirmed data.

### Endpoints (`api/openapi.yaml`)

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/v1/tax-cases/{caseId}/calculations` | Run the engine for a confirmed snapshot and a named release; `ETag` is the result hash |
| GET | `/api/v1/tax-cases/{caseId}/calculations` | List runs for the case (newest first, `limit` 1–100) |
| GET | `/api/v1/tax-cases/{caseId}/calculations/{runId}` | Read a run with its trace, hashes and approvals |
| POST | `/api/v1/tax-cases/{caseId}/calculations/{runId}/approvals` | Record a maker-checker decision bound to the run hashes |

All routes require `calculation:run`; the decision route additionally requires
`package:approve`, an MFA-elevated session and, in the service, REVIEWER or
PARTNER.

### Persistence

- Migration `007_computation_runs` adds `calculation_runs` and
  `calculation_approvals` with firm-scoped row-level security, immutable
  provenance columns, unique `(tax_case_id, run_sequence)` and a request-key
  uniqueness rule for idempotent retries.
- Migration `008_calculation_run_supersede_after_insert` moves the supersession
  trigger to `AFTER INSERT`. The prior `BEFORE INSERT` timing failed the
  self-referencing foreign key when a new run superseded the previous row; the
  released `007` file is unchanged.
- A successful rerun with `forceNewRun: true` inserts a new sequence, sets
  `superseded_by_run_id` on the prior run and invalidates its active approval
  with `SUPERSEDED_BY_NEW_CALCULATION_RUN` in the same transaction.

### Pinned record per run

Snapshot id and SHA-256, release code, release kind and SHA-256, input hash,
result hash, engine version, computation mode, engine status, `resultStatus`,
the full output trace, warnings and blockers, `computedAt` and the request key.
Identical requests return the stored run; they are not recomputed. `FINAL`
requires a COMPLETE snapshot, a READY_FOR_REVIEW/UNDER_REVIEW case and a
statutory release. `PREVIEW` converts blockers to warnings and always carries
`computationMode: PREVIEW`.

The only resolvable release in this build is `ENGINE-TEST-NON-STATUTORY`
(`releaseKind: ENGINEERING_TEST`). It is refused when the API's
`allowEngineeringTestRelease` flag is false (production), and every result is
persisted with `resultStatus: NOT_A_TAX_RESULT` and a disclaimer. A request for
`STATUTORY-2026-27-ITR1` or any other statutory code returns 404 because no such
release exists.

### Review screen

`/cases/[caseId]/calculations/[runId]` shows the pinned provenance, totals, every
trace line (amount, method, legal provision, released parameter, source fact ids,
explanation), warnings/blockers, supersession state, and the approval history
with an APPROVED/REJECTED form. Engineering runs display a
`NOT A TAX RESULT` banner; an engineering decision is labelled
`ENGINEERING_ACKNOWLEDGEMENT`, never a statutory CA approval. The screen
typechecks and builds; it has not been exercised in a browser because no
authenticated session provider is available in this environment (P4).

### Verification

`apps/api/test/computations.integration.test.ts` exercises the slice against
embedded PostgreSQL through HTTP: unauthenticated rejection, snapshot build,
case advancement, FINAL success with stored trace and hashes, idempotent retry,
cross-firm isolation, incomplete-snapshot FINAL refusal with PREVIEW acceptance,
unknown statutory release refusal, role enforcement (preparer/read-only/reviewer),
self-approval refusal, duplicate decision refusal and forced-rerun supersession
with approval invalidation.
