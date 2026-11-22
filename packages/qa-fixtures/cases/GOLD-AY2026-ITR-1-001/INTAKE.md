# GOLD-AY2026-ITR-1-001 — CA intake checklist

Reserved first golden case for Wave 2. The manifest currently declares the slot
only (`status: DRAFT`, every evidence field null). Nothing here may be filled by
engineering: the anonymised documents, the official utility computation and the
signed expected results must come from the CA owner and CA reviewer.

Scenario under test: resident individual, one salaried employer, bank interest,
TDS credit, basic Chapter VI-A deductions, old vs new regime comparison, ITR-1.
This is the Wave 2 milestone case; see `docs/WAVE2_TAX_ENGINE.md` and
`docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`.

## 1. Documents the CA owner supplies (anonymised)

- [ ] Form 16 from the single employer for FY 2025-26.
- [ ] AIS/TIS and Form 26AS for the same year.
- [ ] Bank interest certificate (savings and, if any, fixed deposits) covering
      the interest claimed in other sources.
- [ ] Investment/insurance evidence for every Chapter VI-A deduction claimed
      (80C, 80D and 80TTA in the intended slice).
- [ ] Prior-year return only if a carry-forward affects this year (otherwise
      state that none applies).
- [ ] Permission record reference confirming internal testing use of the case.

Identifiers must be removed or tokenised per section 3 of
`docs/CA_GOLDEN_CASE_SUBMISSION_PACK.md`. The original-to-fixture mapping stays
outside the repository and is referenced only by `anonymisation.mapping_ref`.

## 2. Expected result the CA reviewer supplies

- [ ] Official utility computation for AY 2026-27, prepared independently of
      this engine, with its utility/schema version identified.
- [ ] Worksheet showing: salary income, other-source income, gross total income,
      each deduction allowed per regime, total income, slab tax, rebate,
      surcharge, cess, interest, gross liability, each tax credit, and net
      payable or refund — for both regimes plus the selected regime.
- [ ] The pinned ITR-1 schema release, schema SHA-256 and validation release used
      by the utility.
- [ ] Signed approval: reviewer, date, sign-off reference.

The engine's own output must never be presented as, or copied into, the expected
result. An AI-generated calculation is not an expected result either. The values
must be derived from the CA's independent computation.

## 3. Release inputs the case will be pinned to

- [ ] `rule_release_ids`: one CA-approved AY 2026-27 release. None exists yet;
      the statutory sources are not archived in the knowledge base.
- [ ] `schema_release` + `schema_sha256`: exact ITR-1 schema bytes, not `latest`.
- [ ] `validation_release`: the matching validation document release.

## 4. Acceptance path for this slot

1. Owner returns the pack; place anonymised artefacts in this directory, record
   their SHA-256 values and set `status: ANONYMISED`.
2. CA reviewer verifies the expected computation and signs; set
   `status: CA_VERIFIED` and fill `expected.*` and `review.*`.
3. After the release exists and the engine reproduces the expected result, fill
   `releases.*`, attach the ITR JSON and validation outcome, and set
   `status: APPROVED`.
4. `pnpm validate:fixtures` must pass at every transition; an `APPROVED` fixture
   is the only thing that can satisfy the release gate in `pnpm validate:rules`.

Synthetic fixtures such as `ENGINE-SYNTHETIC-001` prove arithmetic and the
pipeline; they are marked engineering-only and cannot be promoted to this slot.
