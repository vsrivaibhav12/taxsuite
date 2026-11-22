# Legislation coverage inventory

Status vocabulary: an official URL is not an archived statutory source. A source counts as held only when its bytes, retrieval metadata and SHA-256 are stored locally (see `10_Source_Register/SOURCE_HIERARCHY.md`).

## Income-tax Act, 1961

- **Not archived.** The only record is an official consolidated-edition URL (indexed as amended by Finance Act 2026). Retrieval attempts returned HTTP 403; no bytes are held (LSR-ITR1-01).
- Use for AY 2026-27 and earlier tax periods as applicable, while checking relevant Finance Act commencement and savings. For AY 2026-27 the applicable text is the Act as amended up to the Financial Year 2025-26 enactments, not the Finance Act 2026.
- Do not assume a single consolidated edition resolves every historical date. For historical computations, reconstruct the law as at the relevant date and preserve amendments/commencement.
- Collect/retain separate Finance Acts (at least relevant years), commencement notifications, CBDT notifications/circulars and binding case law affecting the target rules.

## Income-tax Act, 2025

- **Not archived.** Only an official URL is recorded; retrieval returned HTTP 403 and no bytes are held.
- The Act is Act 30 of 2025; it generally commenced 1 April 2026 subject to provision-specific commencement.
- Framework for Tax Year 2026-27 (income FY 2026-27). It is not the framework for AY 2026-27.
- Read section 536 repeal and savings alongside the commencement section and the relevant transitional FAQs.
- Do not route legacy AYs into the 2025 Act merely because the return is filed after 1 April 2026.

## Finance Acts

- **Finance Act 2025 (Act No. 7 of 2025, assented 29 March 2025) — held.** Retrieved 2026-11-21 from the official e-Gazette `CG-DL-E-29032025-262125`; archived at `03_Finance_Acts/Finance_Act_2025.pdf`, SHA-256 `6eb45d58a1859b5a25ab3d4ce9a56726121662d76b2ce3ee3b87b66274d42dd6`. This is the source of the AY 2026-27 First Schedule rates. Provision-level commencement mapping and CA sign-off are still outstanding (LSR-ITR1-02).
- **Finance Act 2026 — not archived.** Only an official URL is recorded (`…/finance-act-2026-pdf-1`); retrieval returned HTTP 403 and no bytes are held. It supplies amendments for Tax Year 2026-27 (income FY 2026-27) and later, and must not be cited for an AY 2026-27 computation. The apparent contradiction between "FA 2026 indexed" and "FA 2025 supplies AY 2026-27 rates" is resolved by framework: AY 2026-27 stays under the 1961 Act with FA 2025 rates; the 2025 Act and FA 2026 begin with income FY 2026-27.
- For every year supported by the product, identify the Finance Act(s) and provision-specific commencement dates. Obtain the enacted Act, not the Bill, from official Gazette/India Code/CBDT archive and record exact metadata.

## Other primary and related statutes that may be required

TaxSuite's complete product scope may require more than the Income-tax Act. Add separate, scoped legal modules where features need them:

- Black Money (Undisclosed Foreign Income and Assets) and Imposition of Tax Act, 2015 and Rules.
- Prohibition of Benami Property Transactions Act, 1988 (where relevant to notices/disclosure workflows).
- Double Taxation Avoidance Agreements (treaty text, protocols, MLI positions and notifications) for non-resident / foreign income cases.
- Companies Act, 2013 and accounting standards only to the extent relevant to computation, audit and corporate tax workflows.
- FEMA / RBI directions for foreign remittance reporting only to the extent in product scope; do not conflate FEMA with income-tax taxability.
- Securities transaction tax, stamp duty, state laws and other levy sources where they affect a tax calculation; source each separately.

Do not add these statutes to a calculation merely because they are adjacent. Create a feature-specific scope, source list and review owner.
