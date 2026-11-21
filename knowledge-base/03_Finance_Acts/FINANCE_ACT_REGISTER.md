# Finance Act register and versioning protocol

| Finance Act | Current KB state | Required action |
|---|---|---|
| Finance Act 2026 | Official standalone PDF indexed; consolidated in both Act texts as applicable | Archive, hash, map every amendment to provision and commencement date |
| Finance Act 2025 | Enacted text obtained 2026-11-21 from the official e-Gazette (`CG-DL-E-29032025-262125`, Act No. 7 of 2025, assented 29 March 2025); archived at `03_Finance_Acts/Finance_Act_2025.pdf` with SHA-256 recorded | Map every amendment to its provision and commencement date; CA sign-off (LSR-ITR1-02) |
| Earlier Finance Acts | Not fully downloaded in this KB | Collect only as required by supported historical years; build a year-to-year amendment matrix |

## Rule-engine requirement

Never store a single tax-rate table named `current_rates`. Rates/limits must be identified by statute, person type, income character, date/period, regime/election and other statutory predicates. A Finance Act amendment may have different effective dates for different sections. Store each change as a versioned rule, not an annual overwrite.
