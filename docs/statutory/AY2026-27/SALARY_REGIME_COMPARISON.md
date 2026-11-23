# Salary — old regime versus new regime (section 115BAC), AY 2026-27

Status: **DRAFT FOR CA REVIEW.** Basis labels as in `SALARY_LEGAL_SOURCE_REGISTER.md`. Every cell is
`DRAFTER_UNVERIFIED` unless marked `VERIFIED_ARCHIVED`. The authoritative list of what section 115BAC disallows is the
Act's own text (`B-01`), which is not archived; the CA must confirm every row against it.

## 1. Regime selection

| Question | Draft position | Basis |
| --- | --- | --- |
| Which regime applies to salary income? | The taxpayer's final return regime. For an individual without business or professional income the new regime applies by default unless the taxpayer opts out in the return; the choice can differ year to year. | `DRAFTER_UNVERIFIED` (s.115BAC(1A), (6); `B-01`) |
| Is the employer's TDS regime the taxpayer's regime? | No. Form 12BAA / the employee's declaration drives employer TDS only. A taxpayer may file under a different regime. | `DRAFTER_UNVERIFIED` (`B-06`) |
| Where does the engine read it? | Taxpayer input `selectedRegime`; employer regime is evidence (`employerReported.tdsRegimeUsed`). | design |
| Tax slabs for AY 2026-27 under the new regime | ₹0–4,00,000 nil; 4,00,001–8,00,000 5%; 8,00,001–12,00,000 10%; 12,00,001–16,00,000 15%; 16,00,001–20,00,000 20%; 20,00,001–24,00,000 25%; above 24,00,000 30%. Not a salary-head matter; recorded because the archived Act confirms the table starts this year. | `VERIFIED_ARCHIVED` (FA 2025 cl. 25, effective 1 April 2026) |

## 2. Salary components

| Component | Old regime | New regime | Treatment in initial release | Basis |
| --- | --- | --- | --- | --- |
| Basic salary, DA, bonus, commission, taxable allowances (s.17(1)) | included | included | Included | `DRAFTER_UNVERIFIED` |
| Perquisite 17(2)(iv) employer-paid obligation | included | included | Included with restrictions | `DRAFTER_UNVERIFIED` |
| Other perquisites 17(2) | included | included | Deferred / blocking | `DRAFTER_UNVERIFIED`; two limits "as may be prescribed" from 1 April 2026 `VERIFIED_ARCHIVED` |
| Profits in lieu 17(3)(i) compensation on termination | included | included | Included with restrictions | `DRAFTER_UNVERIFIED` |
| Other income reported to employer | not salary | not salary | Excluded from salary (warning) | `DRAFTER_UNVERIFIED` |

## 3. Section 10 exemptions

| Exemption | Old regime | New regime | Initial release | Required taxpayer inputs and evidence | Basis |
| --- | --- | --- | --- | --- | --- |
| s.10(13A) HRA, rule 2A | allowed, formula | **not allowed** (s.115BAC(2)(ii)) | Included with restrictions (old regime) | HRA received, salary for rule 2A, rent paid and months, city class, landlord PAN where required, not owner-occupier | `DRAFTER_UNVERIFIED` |
| s.10(5) LTA, rule 2B | allowed within block rules | **not allowed** | Deferred; claim blocks | journey evidence, block-of-years history | `DRAFTER_UNVERIFIED` |
| s.10(14) allowances, rule 2BB | allowed within prescribed limits | **largely not allowed**; some official-duty and disability allowances are the stated exceptions | Deferred; claim blocks | allowance type, amount, expense proof where required | `DRAFTER_UNVERIFIED` — the exception list must be read from the Act (Q11) |
| s.10(10) gratuity | allowed within limit | allowed (not within the disallowed list) | Deferred; claim blocks | retirement/termination facts, Payment of Gratuity Act coverage | `DRAFTER_UNVERIFIED` |
| s.10(10AA) leave encashment on retirement | allowed within limit | allowed | Deferred; claim blocks | retirement facts, employer type, notified limit (`B-07`) | `DRAFTER_UNVERIFIED` |
| s.10(10C) voluntary retirement | allowed within limit and scheme conditions | allowed | Deferred; claim blocks | approved scheme evidence | `DRAFTER_UNVERIFIED` |
| s.10(10A) commuted pension | allowed within rules | allowed | Deferred; claim blocks | pension facts | `DRAFTER_UNVERIFIED` |

Rule of the engine: an amount reported as exempt in Form 16 is **never** admitted automatically in either regime.
It is admitted only when this table marks the section included, the regime allows it, and the underlying facts are present.

## 4. Section 16 deductions

| Deduction | Old regime | New regime | Basis |
| --- | --- | --- | --- |
| s.16(ia) standard deduction | lower of salary and ₹50,000 | lower of salary and ₹75,000 | `DRAFTER_UNVERIFIED` (`B-02`, `B-03`) |
| s.16(ii) entertainment allowance | central or state government employer category only (working design P2); lower of ₹5,000, 20% of salary excluding allowances and perquisites, and the allowance received | **not allowed** | `DRAFTER_UNVERIFIED` |
| s.16(iii) tax on employment | the tax paid in the year (art. 276 ceiling to be confirmed) | **not allowed** | `DRAFTER_UNVERIFIED` |

Per the brief, the new regime must reflect the restriction on s.16(ii) and s.16(iii): both are shown as not allowed above and
are exercised by candidate cases SAL-C09 (professional tax) and the regime-pair SAL-C01/SAL-C02. The statutory wording of the
restriction (the list inside s.115BAC(2)) is Q2.

## 5. Same-input comparison

Candidate cases SAL-C01 (new) and SAL-C02 (old) use identical inputs (gross ₹8,00,000): new-regime salary income ₹7,25,000,
old-regime ₹7,50,000. The 25,000 difference is the standard-deduction difference only. These are drafts, not approved results.

## 6. Form 16 and regime

When a Form 16 was prepared on the old regime (it shows an HRA exemption) and the taxpayer files under the new regime
(SAL-C07), the engine computes under the new regime, reports the employer's exemption as not admissible and reports the difference
between computed salary and the employer's taxable salary. It never adopts the employer's figure.

## 7. What a CA must confirm in this document

Q2 (exact s.115BAC(2) list and exceptions), Q11 (allowance exceptions), Q12 (regime carrier), plus the standard-deduction amounts (Q4 and
`B-02`). Until then this table may not feed a rule release.
