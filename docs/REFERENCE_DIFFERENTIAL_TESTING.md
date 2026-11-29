# Reference differential testing

This document describes the development-only comparison harness for the pinned `itr-wala` reference.

## Purpose

The harness compares TaxSuite and `itr-wala` on a small set of synthetic AY 2026-27 cases where the two engines intentionally overlap. It is a discrepancy-finding tool for QA-001A/B/C and QA-002. It does not create golden truth, approve a rule release, or verify statutory correctness.

The controlling direction remains:

- TaxSuite's engine remains the only production computation path.
- Every material TaxSuite output still comes from the deterministic decimal engine, effective-dated release and immutable snapshot.
- `itr-wala` output is an external engineering signal. A match is not proof of law; a difference is not proof that TaxSuite is wrong.
- Every difference must be adjudicated against primary law and recorded before it can become a fixture or rule change.

## Pinned reference

The pin is committed at `packages/qa-fixtures/reference/itr-wala.pin.json`.

Current pin:

- Repository: `https://github.com/karanb192/itr-wala.git`
- Commit: `4aa32fbded6545c16b8da25f9f5f67246ceb03ca`
- License: MIT
- Checkout: `.dev/reference/itr-wala` (ignored by Git)

The checkout is fetched only by an explicit command. The normal differential run refuses to execute unless the checkout HEAD exactly matches the pinned commit and the MIT licence file is present.

```bash
pnpm reference:itr-wala:pin
pnpm test:differential:itr-wala
pnpm test:differential:itr-wala -- --fuzz 100 --seed 20261127
```

The first command requires network access. Later runs use the local checkout and do not fetch unless `--fetch` is passed directly to the package script. `--fuzz` adds deterministic generated overlap cases to the static scenario set; the seed is recorded in the report.

The generated report defaults to `.dev/reference/itr-wala-report.json` and is ignored by Git.

## Current overlap scenarios

The first scenario set compares both old and new regimes for:

1. New-regime salary at the section 87A threshold.
2. New-regime salary immediately above the section 87A threshold, exercising marginal relief.
3. Old-regime salary with 80C, 80D and bank-interest 80TTA.
4. Let-out house property with municipal taxes and borrowed-capital interest.
5. Salary with self-occupied interest set-off in the old regime only.
6. Self-occupied interest above the old-regime section 24(b) cap.
7. Old-regime 80C, 80D and 80TTA claims above their released caps.
8. Let-out property where municipal taxes exceed rent and annual value floors at zero.

Scenario 7 currently records an adjudicated `EXPECTED_DIFF`: the reference allows a regular taxpayer's full ₹30,000 section 80D claim, while TaxSuite applies the released ₹25,000 self/family cap. The declaration is pinned to the exact amounts and must be reviewed if either engine changes.

Each scenario compares:

- total income per regime; and
- tax before interest per regime.

Interest, credits, presumptive income, retirement exemptions and unsupported income heads are outside the comparison set.

## Capital-gains scenarios

Thirteen static scenarios plus four mixed-bucket cases (AY2026-CG-*) compare positive gains in the five reference buckets (111A, 112A, 112, slab-rate, VDA): basic-exemption absorption order, the Rs 1,25,000 s.112A exemption, surcharge bands and marginal relief. The reference models no loss set-off and no indexed option for pre-July-2024 property, so TaxSuite's category netting, cross-category set-off and excess-tax relief (A-081, A-083) cannot be compared here; they rest on the unit tests and the ITR-2 portal-rule checks. Two scenarios carry an adjudicated EXPECTED_DIFF on the old-regime rebate against s.112 tax (A-066).

## Seeded fuzz scenarios

`createItrWalaFuzzScenarios(count, seed)` generates additional synthetic overlap cases. The generator is deterministic and deliberately stays inside adjudicated overlap:

- professional tax is at or below the released cap;
- 80D is at or below the regular self/family cap, avoiding the adjudicated reference limitation;
- the TaxSuite 80TTA claim equals the amount the reference derives automatically;
- only salary, savings/FD interest, 80C/80D/80TTA and one house property are generated.

A fuzz difference is handled exactly like a static-scenario difference: adjudicate against primary law before changing TaxSuite or declaring an expected difference.

## Golden-case candidates

```bash
pnpm generate:golden-candidates
```

The candidate generator selects matching static scenarios first, then seeded fuzz scenarios, and writes DRAFT fixture folders under `packages/qa-fixtures/cases`. Each candidate contains synthetic TaxSuite input, the reference input and metadata, but no expected computation, no expected ITR JSON and no reviewer sign-off. Owner review must independently derive expected results before any candidate can move beyond DRAFT.

## Adding or changing a scenario

Scenarios live in `packages/qa-fixtures/src/reference/itr-wala-scenarios.ts`.

For every new scenario:

1. Use synthetic data only. No PAN, Aadhaar, client name, real employer or real document value.
2. Map only fields that have an explicit semantic equivalent in both inputs.
3. Keep TaxSuite input as `TaxCaseInput` and run it through `computeTaxCase` with `ACT1961.AY2026-27.R1`.
4. Keep the reference input in `itr-wala`'s documented schema.
5. Compare only amounts whose meaning is identical. Do not compare a TaxSuite trace line with an unrelated reference subtotal.
6. Add a unit assertion for any anchor behaviour the scenario is intended to protect.

## Handling a difference

A `DIFF` result is a research ticket, not an instruction to change TaxSuite.

An `EXPECTED_DIFF` result means the scenario declares a specific, adjudicated reference limitation. The declaration must name the exact field, both amounts, the reason and the legal basis. The runner fails if an expected difference changes or disappears, so a fixed reference engine or a TaxSuite regression cannot pass silently.

For each difference:

1. Record the scenario ID, pinned reference commit and TaxSuite release code.
2. Identify the exact Act/Rules/Finance Act/notification/form provision.
3. Determine whether the difference is:
   - a TaxSuite defect;
   - a reference-engine defect or limitation;
   - a scope difference;
   - a rounding/stage difference; or
   - an unresolved legal question.
4. If TaxSuite is wrong, fix the engine or release and add a regression test.
5. If the reference is wrong, do not copy its result; record the reason in the scenario notes or a research ticket.
6. If the law is unresolved, create a `LEGAL_SOURCE_REQUIRED` item and keep the scenario out of the golden set.
7. Only an owner-reviewed expected result may become a golden fixture.

## Updating the pin

Do not move the pin casually. For an update:

1. Review the upstream commits between the old and new SHA.
2. Confirm the license remains MIT.
3. Run the upstream test suite from the checkout.
4. Run `pnpm reference:itr-wala:pin` with the new SHA in the pin file.
5. Run `pnpm test:differential:itr-wala` and adjudicate every new difference.
6. Update `THIRD_PARTY_NOTICES.md` if the copyright or licence text changes.

## Safety boundaries

- The harness is not part of `pnpm verify` because it needs a local external checkout and Python.
- The reference process receives only synthetic scenario JSON.
- The harness does not upload data, call TaxSuite APIs, write database rows, or alter fixtures.
- Temporary input files are created outside the repository and deleted after each run.
- Reference JSON numbers are checked before comparison; rupee comparisons must be exact safe integers or decimal strings.
