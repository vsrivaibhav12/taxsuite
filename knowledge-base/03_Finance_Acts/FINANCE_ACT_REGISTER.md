# Finance Act register and versioning protocol

| Finance Act | Framework and period | Current KB state | Required action |
|---|---|---|---|
| Finance Act 2026 | Income-tax Act, 2025 — Tax Year 2026-27 (income FY 2026-27) and later, provision-specific commencement. **Not** an AY 2026-27 source. | Not archived. The only record is an official URL (`…/finance-act-2026-pdf-1`); retrieval attempts returned HTTP 403 on 2026-11-15 and no bytes are held. | Obtain authentic bytes through a permitted channel and hash them; map every amendment to its provision and commencement date. Do not cite it for any AY 2026-27 rate, slab, rebate or threshold. |
| Finance Act 2025 | Income-tax Act, 1961 — AY 2026-27 (income FY 2025-26), First Schedule rates | Enacted text obtained 2026-11-21 from the official e-Gazette (`CG-DL-E-29032025-262125`, Act No. 7 of 2025, assented 29 March 2025); archived at `03_Finance_Acts/Finance_Act_2025.pdf`, SHA-256 `6eb45d58a1859b5a25ab3d4ce9a56726121662d76b2ce3ee3b87b66274d42dd6` | Map every amendment to its provision and commencement date; CA sign-off (LSR-ITR1-02) |
| Earlier Finance Acts | Income-tax Act, 1961 — legacy assessment years | Not fully downloaded in this KB | Collect only as required by supported historical years; build a year-to-year amendment matrix |

## Rule-engine requirement

Never store a single tax-rate table named `current_rates`. Rates/limits must be identified by statute, person type, income character, date/period, regime/election and other statutory predicates. A Finance Act amendment may have different effective dates for different sections. Store each change as a versioned rule, not an annual overwrite.
