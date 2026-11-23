# Finance Act register and versioning protocol

Updated: 2026-11-23 for Stage 0A dual-track reconciliation.
Detailed clause register: `docs/statutory/FA2026_APPLICABILITY_REGISTER.md` and `docs/statutory/FA2026_APPLICABILITY_REGISTER.csv`.

| Finance Act | Framework and period | Current KB state | Required action |
|---|---|---|---|
| Finance Act 2026 | **Dual-track source.** Section 2 and First Schedule Part I-A supply annual rates for AY 2026-27 under the Income-tax Act, 1961. Section 3 and First Schedule Part I-B supply annual rates for Tax Year 2026-27 under the Income-tax Act, 2025. Clauses 4–34 amend the 1961 Act; clauses 35–129 amend the 2025 Act; later clauses include transition, indirect-tax and miscellaneous matters. Every clause requires its own applicability and commencement decision. | Research-retrieved from the official e-Gazette on 2026-11-23 but **not archived** in the knowledge base. Research SHA-256 `f01136356e61b2534328153941a68f13afd06fe8587d347757c89101d9cc564f`; official URL `https://egazette.gov.in/WriteReadData/2026/271439.pdf`. CBDT URL returned HTTP 403 in an automated retrieval; no bypass was attempted. | Move exact bytes to immutable knowledge-base storage through the source-acquisition record; confirm page-1 identity and instrument number; map every amendment to its provision and commencement date; obtain CA sign-off before any release cites it. Do **not** treat every FA 2026 amendment as applying to FY 2025-26. |
| Finance Act 2025 | Income-tax Act, 1961 — amendment provenance for AY 2026-27 and earlier periods, subject to provision-specific commencement. It remains an archived Track A source and does not displace FA 2026 s.2/Part I-A. | Enacted text obtained 2026-11-21 from the official e-Gazette (`CG-DL-E-29032025-262125`, Act No. 7 of 2025, assented 29 March 2025); archived at `03_Finance_Acts/Finance_Act_2025.pdf`, SHA-256 `6eb45d58a1859b5a25ab3d4ce9a56726121662d76b2ce3ee3b87b66274d42dd6` | Map every amendment to its provision and commencement date; reconcile with FA 2026 s.2/Part I-A and any subsequent applicable amendment; CA sign-off (LSR-ITR1-02). |
| Earlier Finance Acts | Income-tax Act, 1961 — legacy assessment years | Not fully downloaded in this KB | Collect only as required by supported historical years; build a year-to-year amendment matrix. |

## Rule-engine requirement

Never store a single tax-rate table named `current_rates`. Rates/limits must be identified by statute, person type, income character, date/period, regime/election and other statutory predicates. A Finance Act amendment may have different effective dates for different sections. Store each change as a versioned rule, not an annual overwrite.

## Stage 0A applicability rules

1. AY 2026-27 income of FY 2025-26 remains under the Income-tax Act 1961 / Rules 1962.
2. Finance Act 2026 s.2 and Part I-A are relevant to AY 2026-27 annual rates.
3. Finance Act 2026 amendments to the 2025 Act are Track B sources and are not Track A law.
4. Retrospective or deemed-effective clauses are not automatically FY 2025-26 income-computation rules; each requires a CA applicability decision.
5. No tax rate, slab, rebate, threshold or rounding value may be released from this register alone.
