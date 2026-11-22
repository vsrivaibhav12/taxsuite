# Interest engine — architecture review

**Date:** 22 November 2026. **Baseline:** `cf98701` plus the current uncommitted C1/C2 corrections.
**Scope:** `packages/tax-engine/src/computation/interest.ts`, `compute.ts`, the
`INTEREST.PROVISIONS` release contract, and every consumer of the interest result. This is an
engineering review, not a legal opinion. Every legal point below is a question for the CA
reviewer under R2.

## 1. Verdict

The interest module is a **generic instruction interpreter**, not a statutory calculation. It is
well built for what it is — deterministic, traced, never silently zero, release-driven — but the
instruction vocabulary cannot express three of the four interest provisions it claims to model.
Treating its output as statutory interest would be wrong even when every component returns
`COMPUTED`.

Do not convert it into statutory-looking modules until the CA specification
(`INTEREST_SPECIFICATION_FOR_CA_2026-11-22.md`) is approved and golden cases exist (R1, R2, R7,
R9).

## 2. What the engine does today

- `computeInterest` reads `INTEREST.PROVISIONS`, a list of instructions with `trigger`,
  `ratePerMonth`, `baseMethodology`, `monthCounting`, optional `minimumBase`/`minimumInterest` and
  optional `instalments[{dueDate, cumulativePercent}]` (`packages/tax-engine/src/computation/interest.ts`).
- Dates come only from confirmed facts: `ITR_DUE_DATE` and `ITR_FILING_DATE`. Dated credits are
  read from the snapshot; `TDS`/`TCS` are treated as always prepaid, `ADVANCE_TAX` and
  `SELF_ASSESSMENT_TAX` only when paid on or before the relevant date.
- The overall status is `COMPUTED` only when every instruction computed; otherwise
  `MISSING_RULE`, `NOT_COMPUTED` or `MISSING_FACTS`. FINAL converts the gap into a blocker;
  PREVIEW records `PREVIEW_*` warnings and labels the whole output `NOT A TAX RESULT`.
- The engineering release supplies three synthetic instructions (`S234A`, `S234B`, `S234C`) with
  `ratePerMonth: '0'` and `TEST-ONLY … (not statutory)` citations
  (`packages/tax-engine/src/engineering-test-release.ts`).

## 3. Findings

### I1. The instalment period runs to the filing date instead of a fixed period

`computeInstalments` (`interest.ts`, `monthsBetween(instalment.dueDate, filing, …)`) charges each
instalment shortfall from its due date to the filing date. The review's reading of a s.234C-type
provision is a **fixed** period per instalment (three months for the first three, one month for the
last). The computation-review screenshot shows "14 month(s)" for one instalment — a result no
statutory 234C computation produces. *CA to confirm the exact period and month-counting rule.*

### I2. The base is gross tax, not tax less TDS/TCS

For `INSTALMENT_SHORTFALL`, the required amount is `cumulativePercent` of `taxBeforeInterest`,
which is before TDS/TCS, while only advance tax and self-assessment tax count as paid. A salaried
taxpayer fully covered by TDS and with no advance tax would be charged instalment interest that
the statute does not impose. The review's reading is that the base is tax on returned income
**less** TDS/TCS and specified reliefs. *CA to confirm the base and the deduction order.*

### I3. Safe harbours and thresholds cannot be expressed

- The 12%/36% first- and second-instalment safe harbours have no representation.
- The "advance tax paid is less than 90% of assessed tax" condition has no representation; only an
  absolute `minimumBase` exists, which is not the same test.
- The reduced-base behaviour after a part self-assessment payment is not modelled.
- Exemptions from instalment interest (for example, cases the statute relieves from the
  requirement to pay instalments) cannot be represented at all.

### I4. Root cause is the vocabulary, not the arithmetic

`baseMethodology` offers two choices (`TAX_LESS_PREPAID_BY_DUE_DATE`, `GROSS_TAX`) and
`monthCounting` two. Every provision above needs a different combination of trigger, base,
period per instalment, payment allocation and exemption tests. Widening the generic schema would
reproduce the statute inside release data, which R5/R7 discourages for calculation logic and which
is unverifiable by golden tests.

### I5. Consumers previously folded "not computed" into zero

Before this cycle, `compute.ts` did `const interestTotal = interest.total ?? ZERO` and added it to
the liability, then published `grossTaxLiability` and `netPayableOrRefund` unconditionally. A
missing or unverified interest amount therefore appeared as zero in the total. That is fixed:

- `grossTaxLiability`, `taxCreditsAllowed` and `netPayableOrRefund` are published **only** when
  `interest.status === 'COMPUTED'` and a total exists.
- Otherwise the output carries `INTEREST_UNVERIFIED`, the `TAX.GROSS_LIABILITY` and
  `PAYABLE.OR_REFUND` trace lines carry no amount, and the API/web display says the figures are
  not asserted.
- FINAL still blocks on the underlying interest gap; PREVIEW remains `NOT A TAX RESULT`.
- The OpenAPI contract and generated client make the three fields optional.

## 4. What this cycle deliberately did not do

- No provision-specific interest module was written. Writing `compute234C.ts` from the review's
  reading alone would encode unverified law (R1, R2).
- No statutory rate, threshold or month convention was added to a release.
- The generic interpreter was not reshaped to imitate the provisions. Its synthetic instructions
  remain labelled non-statutory; the engineering release cannot yield a `STATUTORY` run.

## 5. Gate for statutory interest

A statutory interest rule may be released only when all of the following exist:

1. The controlling provision and its 2025 Act equivalent are archived as bytes with SHA-256,
   retrieval metadata and a CA confirmation of the mapping (R1, R2, R7, R10).
2. A signed CA specification per provision covering base, rate, period per instalment, month
   counting, payment events, thresholds, exemptions and rounding
   (`INTEREST_SPECIFICATION_FOR_CA_2026-11-22.md`).
3. Provision-specific engine modules and unit tests derived from that specification, not from the
   generic instruction shape.
4. At least the initial golden cases in `QA-001` that exercise zero interest, each shortfall and
   each safe harbour, with CA-approved expected results (R9).
5. A release envelope whose citations, effective dates and source hashes pass `pnpm validate:rules`
   and whose approval scope names the interest provisions.

Until then: statutory interest is **unavailable**. The output must never assert an interest total,
and must never treat the gap as zero.
