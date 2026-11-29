# ITR-2 AY 2026-27: capital-gains schedules, what is mapped and what is left

Status (2026-11-29): built from the pinned schema (V1.2) and the department's validation rules
(V1.0) under assumptions A-080 to A-088 (owner-unverified). The adapter writes Schedule CG,
Schedule 112A, Schedule VDA, table E, Table F, Schedule SI and the capital-gain columns of CYLA,
BFLA and CFL for: listed equity (ss.111A, 112A); land and building, short-term and long-term
(unindexed income with excess-tax relief for the indexed option); other assets (unlisted shares,
bonds, debt funds, listed securities); virtual digital assets; exemptions under ss.54, 54B, 54F and
54EC; current-year, house-property and brought-forward losses.

## Still withheld (a gap is reported and the schedule is left out)

1. **Exemptions under ss.54D and 54G** (A-082). No row in the ITR-2 schema; likely another form.
2. **A house-property loss and a brought-forward capital loss in the same case** (A-086): the engine
   applies the brought-forward loss first, the portal the house-property loss first.

## Still reported as a gap when the case needs it

3. **Buyer details** for a property sale if the state code, country code or another buyer field is
   not filled in (the form captures them now).
4. **Capital Gains Account** date, account number and IFSC when a deposit is claimed and the
   form fields are empty.
5. **Date of filing** of an earlier year's return when the loss entry has none (or the fact
   `LOSS_RETURN_FILING_DATE_<origin>` is not confirmed).
6. **Stamp-duty value above 110% of the price (s.50C)** and **s.50CA value above 110%**: the engine
   does not replace the price, so the adapter reports the gap instead of a wrong gain.

## Not mapped

7. Unutilised earlier exemptions (`UnutilizedCg`), deemed gains, pass-through income and DTAA rows.
8. Owner confirmation of the Schedule SI treatment of the excess-tax relief (A-081), the split of
   SI codes 21 and 22 (A-087) and the placement of the s.112A exemption (A-068).
