# Roadmap status, 2026-12-01

Written when the audit fixes and the roadmap sessions were merged. It records what is in the tree, what
has only been checked by automated tests, and what is deliberately not built. Everything below is
owner-unverified until the Verification Register says otherwise.

## In the tree

- Audit fixes: engine statutory math (savings/FD interest and 80TTB, business-loss heads, surcharge
  thresholds, 80D/80G/80CCD(2), s.234B(2) split, s.234C presumptive and provisos, s.207(2), 87A residency
  gate, leave encashment and commuted pension), form router, Schedule VI-A, ITR-3 GST liabilities, decimal
  rounding, API/DB/web wiring (grants migration 028, health, canvas load, autosave rebase, add-row,
  session cache, draft paths).
- Deduction claim `details` carried into the snapshot, the engine input and the form.
- Live in-browser estimate (delta bar, Alt+R regime view), what-if sandbox, client summary, source tags.
- Canvas filing steps (validate, sign off, download, record acknowledgement), Accept & Post for interest
  and TDS imports, Quick Entry `sal`/`fd`/`sb`/`div` and expressions, Tax and Review rail tabs.
- 100-case ITD utility corpus with entry sheet and diff (`pnpm --filter @taxsuite/qa-fixtures itd:export`).
- Tally ledger suggestions, Schedule III view, broker CSV importer.
- Form 3CD draft, Verify Mode, email intimation ingestor, Express Mode and guarded auto-advance,
  four-way reconciliation matrix with AIS duplicate clusters and Rule 37BA ledger, ITR-5 draft with firm
  partner proposals (migrations 029 to 031).

## Checked only by automated tests

No screen added in this round has been driven in a real browser by a person. The ITD utility installer is
downloaded under `.dev/itd-utility` but has never been installed or run, so no engine figure has been
compared with an official figure. The Redis and worker readiness check has never run against a live Redis.

## Unverified assumptions to register or confirm

- Form 3CD clause numbering (A-3CD-01): from secondary sources, not the notified form.
- Email intimation: label wording, DIN and reference formats, and the s.154 note are guesses from synthetic
  samples; sender authenticity (SPF/DKIM) is not checked.
- Rule 37BA: the rule text is not in the repo; only the ITR Schedule TDS2 columns are cited.
- AIS joint holders and SFT: the AIS contract has no such fields; the matrix treats interest lines as the SFT
  side and never infers the client's share.
- ITR-5 (A-120 to A-130): see `docs/ASSUMPTION_REGISTER.md`.
- Broker importer: header aliases are not checked against a live export of any broker.

## Not built

- ITR-5: non-business income (rent, interest, dividend, capital gains) is still not built, and brought-forward losses,
  the Schedule CYLA and BFLA arithmetic and the department's validation rules are not. Interest and fee, current-year
  loss carry-forward, refund banks, the declaration and the auditor details are built (A-131 to A-133) but the audit
  report itself belongs to the Form 3CD work; distribution is not triggered automatically when a firm case is finalised.
- Section cross-walk between the Income-tax Act, 1961 and the Income-tax Act, 2025: needs the official
  correspondence table as a source; none was written from memory.
- Broker, CAS, Excel and PDF coverage beyond CSV; mutual funds import as listed equity; US stocks and RSUs.
- Open-to-page provenance works only where a record names its extracted fact; most existing records show
  "page not recorded" until something writes that link.
- Unlinked email notices are not persisted; the preparer must keep the file.
- Reconciliation: the Tally books column carries Form 16 facts only.
