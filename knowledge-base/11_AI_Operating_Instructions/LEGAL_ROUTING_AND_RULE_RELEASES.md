# Legal routing and versioned rule releases

## 1. Route by the income period and statutory transition, not by the current calendar date

| Income period / case | Return period | Starting framework | Mandatory caution |
|---|---|---|---|
| FY 2025-26 (1 Apr 2025–31 Mar 2026) | AY 2026-27 | Income-tax Act, 1961 + applicable Income-tax Rules, 1962 | Filing may occur after 1 Apr 2026; that does not move the income period into the new Act. Verify amendments effective for AY 2026-27. |
| FY 2026-27 (1 Apr 2026–31 Mar 2027) | Tax Year 2026-27 | Income-tax Act, 2025 + Income-tax Rules, 2026 | Verify notified new-Act forms, current schema/utility and all subsequent amendments before enabling. |
| Earlier FY/AY | Relevant historical AY | Act/Rules and amendments as effective for that period | Do not run historic returns with today's rates/thresholds. |
| Prior-year proceedings continuing after 1 Apr 2026 | Case-specific | Analyse section 536 repeal/savings and transaction/proceeding rules | Never route solely by current date or current return year. Requires CA/legal review. |
| Cross-period events (e.g., remittance after 1 Apr 2026 for earlier accrued income) | Mixed | Procedural compliance may follow event date while substantive taxability follows accrual period | Apply the official transition FAQ only after verifying the relevant Act/Rules. |

## 2. Database routing contract

Use the existing domain distinction:
- `framework = ACT_1961` must pair with `period_kind = FINANCIAL_YEAR` or `ASSESSMENT_YEAR` according to the product's explicit period model (do not conflate the source income period and return filing period).
- `framework = ACT_2025` must pair with `period_kind = TAX_YEAR` for the new Act tax computation/return domain.
- If a legacy proceeding references both FY/AY and a post-commencement action, represent both dimensions rather than forcing a single period field.

The current engineering SQL may enforce a particular `period_kind` pairing. If a required period cannot be represented, raise a schema change request; do not bypass the constraint.

## 3. Rule release lifecycle

`DRAFT → SOURCE_VERIFIED → CA_REVIEWED → APPROVED → RELEASED → SUPERSEDED`

- Draft: code and sources incomplete; not used in production.
- Source verified: source URLs, exact provision/rule text, amendment chain and applicability checked.
- CA reviewed: technical interpretation and test expectations approved.
- Approved: release candidate locked.
- Released: immutable package used by calculations; identified by release ID and SHA-256.
- Superseded: replaced by a new release; old outputs remain reproducible.

## 4. Source-to-code mapping

Every code rule must map to:
1. Act provision and relevant definitions.
2. Finance Act amendment(s) and commencement date(s).
3. Rules and prescribed form / schedule, if any.
4. CBDT notification/circular/instruction, if relevant.
5. Case-law / binding precedent if it materially affects interpretation (to be CA-reviewed).
6. Portal ITR field, schema path and validation ID if serialized.
7. Test fixtures with expected outputs.

## 5. Important form transitions

The CBDT transition FAQs list examples of old-to-new form mapping including:
- Forms 15CA / 15CB → Forms 145 / 146 under Rules 2026.
- Forms 3CA / 3CB / 3CD → unified Form 26 under Rules 2026.
- Forms 15G / 15H → Form 121.
- Form 13 → Form 128.
- Form 10E → Form 39.

This is an indicative mapping from the official FAQ. The new form, precise prescribed rule, threshold and effective date must be checked before coding.

## 6. Special warning

A form's filing date does not automatically determine the law applicable to the underlying income. The event date, income period, accrual, assessment year/tax year, savings provisions and specific statutory wording can all matter. Use a decision table per workflow and require reviewer confirmation for cross-period matters.
