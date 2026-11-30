# ITD utility corpus (AY 2026-27)

100 invented cases for comparing this engine with the Income Tax Department's own offline
utility. The cases sit at the thresholds where tax software disagrees: the 87A rebate and its
marginal relief, every surcharge boundary, senior-citizen limits, Chapter VI-A edge cases,
special-rate gains, house-property loss, presumptive income and sections 234A, 234B, 234C and 234F.

The expected figures come from the utility, entered by a person. This repository never generates
them, and the engine's own figures are never copied into the results.

## Workflow

1. `pnpm --filter @taxsuite/qa-fixtures itd:export` writes to `.dev/itd-corpus/`:
   - `entry-sheet.md`: what to key into the utility for each case, in plain English.
   - `results-template.csv`: one row per case; fill the empty columns from the utility's output.
   - `engine-results.csv`: the engine's figures, for reference only.
2. Key each case into the utility (any placeholder PAN and name), record the figures shown.
   Totals are per regime; interest and the 234F fee are for the new regime, the default.
   Leave a cell empty when the utility does not show it.
3. Save the filled file as `itd-results.csv` and run
   `pnpm --filter @taxsuite/qa-fixtures itd:diff -- itd-results.csv`.
   The report (`diff-report.md` and `.json`) lists every case where the engine and the utility
   disagree, and exits non-zero if any do.

## How figures are compared

The utility reports whole rupees. The engine's paise are rounded half-up to a rupee, then compared.
A gap of up to ten rupees where the utility's figure is a multiple of ten is reported as
`ROUNDING` (sections 288A and 288B round totals and tax to the nearest ten), not as a disagreement.
Anything else is `DIFFERENT`. A cell left empty is `NOT_RECORDED`; a case with nothing recorded is
`INCOMPLETE`, never a match.

A difference is not a verdict on who is right. Check the utility version and what was entered first.
The result is engineering evidence. It is not a golden case and does not replace the owner's
verification in the register.
