# ITR-2 AY 2026-27: capital-gains schedules not yet mapped

Status: `LEGAL_SOURCE_REQUIRED` / data-capture items (2026-11-28). The engine computes these cases
(see assumptions A-060 to A-073); the ITR-2 adapter withholds the whole capital-gains schedule for
them and reports a gap, so a draft is never filed with a partly right section. Mapped today:
listed equity under ss.111A and 112A with no loss and no exemption.

Each item below needs the owner's answer, or a field the system does not yet collect, before the
mapping can be written without guessing (R2, R4, R12).

## Land and building (Schedule CG, `SaleofLandBuild`)

1. **Transferee details.** Each row may carry `TrnsfImmblPrprty` (buyer name, PAN or Aadhaar,
   percentage share, amount, address, state, country, PIN).
   The transaction form now captures buyer name, PAN, share, property address and PIN
   (2026-11-29); the state code and country are not yet captured, and whether the portal requires
   the block for every sale is still to confirm.
2. **Schedule SI code for ordinary s.112 gains at 12.5%.** The schema offers `21`, `22` and
   `21ciii` among others. `22` also appears as `Proviso112SectionCode`, which suggests the
   no-indexation option, but the schema does not say what `21` means for AY 2026-27. Confirm
   against the official utility or the ITR-2 validation rules.
3. **Indexed option (s.112 proviso).** `TaxSec1121aiiB`, `TaxSec1121a`, `ExcessAmtSec1121a` and
   `Proviso112Applicable` encode the choice between 12.5% without indexation and 20% with it.
   Their exact arithmetic is not documented in the schema. `LTCGonImmvblPrprtyBE` and
   `TotalDednForEiB` appear to carry the other basis; confirm.
4. **Index values.** `AquisitCostIndex` and `CostOfImpIndex` take the Cost Inflation Index of the
   acquisition year and of each improvement year (A-062 holds the series).
5. **Exemptions.** `ExemptionOrDednUs54` takes `54`, `54B`, `54F` and `54EC` rows and a grand total;
   `DeductionUs54F` also appears on the equity, bond and other-asset rows. Confirm that the amount
   in each row is the exemption already taken off the gain, as the engine reports it.

## Other long-term and short-term assets

6. **Unlisted shares, debt funds, bonds, other assets** (`SaleofBondsDebntr`, `SaleofAssetNADtls`,
   `SaleOnOtherAssets`, `Proviso112Applicable`). Needs the asset-class to schema-row table and the
   treatment of `FullValueConsdSec50CA` (unlisted shares valued under s.50CA).
7. **Virtual digital assets.** `IncmFromVDATrnsf` is a single amount; confirm whether the schedule
   also needs the per-transaction detail the portal collects elsewhere (Schedule VDA).

## Losses

8. **Date of filing of earlier returns.** Schedule CFL needs `DateOfFiling` for each earlier year.
   Loss balances record the year of origin but no filing date. The loss form now captures it
   (`priorReturnFilingDate`, 2026-11-29); existing rows need it filled in, or it can be taken from
   the prior-year ITR JSON.
9. **Current-year set-off matrix.** `CurrYrLosses` is a rate-by-rate table (`InStcg20Per`,
   `InLtcg12_5Per`, `StclSetoff20Per`, `LtclSetOff12_5Per` and so on). The engine reports net
   buckets and the loss used per brought-forward balance, not the set-off per cell. It must emit
   that table, in the schema's order of application, before CYLA, BFLA and CFL can agree with it.
10. **Placement of the s.112A exemption** (A-068, already open): confirm where the utility deducts
    the Rs 1,25,000.

## What would unblock the work

Answers to items 2, 3 and 5, confirmation that the captured fields in items 1 and 8 are enough,
and the owner's confirmation of A-068. Item 9 is an engine change that can be built as soon
as the set-off order in the schema is confirmed.
