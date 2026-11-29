# ITR-2 AY 2026-27: capital-gains schedules, what is mapped and what is left

Status (2026-11-29): built from the pinned schema (V1.2) and the department's validation rules
(V1.0) under assumptions A-080 to A-086 (owner-unverified). The adapter writes Schedule CG,
Schedule 112A, Schedule VDA, table E (set-off of the year's losses), Table F, Schedule SI and the
capital-gain columns of CYLA, BFLA and CFL for: listed equity (ss.111A, 112A); land and building,
short-term and long-term without indexation; other assets (unlisted shares, bonds, debt funds,
listed securities); virtual digital assets; exemptions under ss.54, 54B, 54F and 54EC; current-year
and brought-forward losses.

## Still withheld (a gap is reported and the schedule is left out)

1. **Indexed option on land or building** (A-081). The portal takes the unindexed gain into total
   income and gives the saving as an excess-tax relief; the engine puts the indexed gain in total
   income. Owner decision needed: follow the portal (change the engine) or keep the engine.
2. **Exemptions under ss.54D and 54G** (A-082). No row in the ITR-2 schema; likely another form.
3. **A house-property loss set off against capital gains** (A-086). Order differs from the portal.
4. **Cross-category loss set-off where the portal's netting differs from the engine** (A-083).
   Owner decision needed: make the engine net inside each category first, as the portal does.
5. **Mixed Schedule SI codes 21 and 22** in the same s.112 bucket (A-080): the engine reports one
   bucket. Needs the engine to keep listed securities and other assets apart.

## Still asks for data the system does not yet hold

6. **Buyer's state and country codes** on each property sale (`TrnsfImmblPrprty`); the form
   captures name, PAN, share, address and PIN only.
7. **Capital Gains Account** date, account number and IFSC when a deposit is claimed (ss.54, 54B,
   54F); `DepositDate`, `AccountNo`, `IFSC` are not captured.
8. **Date of filing** of each earlier year's return (Schedule CFL `DateOfFiling`): confirm the fact
   `LOSS_RETURN_FILING_DATE_<origin>` (A-085); the loss form's `priorReturnFilingDate` does not
   yet reach the adapter.
9. **Stamp-duty value** (`stampDutyValue`) and **s.50CA value** (`fmv50CA`): the engine does not
   apply ss.50C and 50CA; the adapter reports a gap when either would change the gain.
10. **Unutilised earlier exemptions** (`UnutilizedCg`) and the deemed-gain fields are not mapped.
