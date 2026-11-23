# ITR-1 review draft, return identity and frozen review packages

Status: **implemented as a review aid. Not filing-capable.** Date: 23 November 2026.
Framework and period: Income-tax Act, 1961, AY 2026-27 (income FY 2025-26), form ITR-1.
Pinned artefact: `ITR-1_2026_Main_V1.1.json` (SHA-256 `6a0ef9f6…8ce763`, status `CANDIDATE`, utility 1.2.5).
Related rules: R2 (no guessing), R5 (adapters separate from computation), R6, R10, R11, R13, R14.

## What exists

| Piece                      | Where                                                                                           | Purpose                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Candidate ITR-1 adapter    | `packages/itr-adapters/src/itr1-ay2026-27.ts`                                                   | Pure, deterministic mapping of a saved run and identity to the ITR-1 JSON shape. No rounding, no invention. |
| Draft endpoint             | `GET /tax-cases/{caseId}/calculations/{runId}/return-draft`                                     | Builds the draft, validates it against the pinned schema, reports gates, coverage and gaps. Persists nothing. |
| Return identity            | `GET/PUT /clients/{clientId}/taxpayer-identity`, migration `011`                                | Date of birth, father's name, address, employer category, bank accounts. Encrypted at rest.            |
| Frozen review packages     | `POST …/calculations/{runId}/return-packages`, `GET …/return-packages[/{id}]`, migration `012`  | An immutable, encrypted copy of one draft with its payload hash.                                       |
| Hash-bound review          | `POST …/return-packages/{id}/reviews`                                                           | A reviewer acknowledges one exact payload hash. **Not** a filing approval.                             |
| Refused filing approval    | `POST …/return-packages/{id}/approvals`                                                         | Always 409 while a gate is open; names the gates; records nothing.                                     |
| Pages                      | `…/return-draft`, `/clients/{id}/taxpayer-identity`, `/cases/{id}/return-packages/{id}`         | Review draft, identity form, package review.                                                           |

## Gates that keep it from filing

1. **RUN** — the run must be FINAL on a statutory rule release. Only the non-statutory engineering release exists.
2. **Gate A** — CA approval of the ITR-1 field subset and mapping. The mapping is a candidate.
3. **Gate B** — an approved pairing of form, schema, validation document and utility. The schema release is `CANDIDATE`.
4. **Gate C** — a CA-approved golden case with independently derived expected JSON. None exists.

`exportable` is the constant `false` in every response and in the contract. There is no export, download or
submission endpoint, and the ERI integration stays disabled (R11, R14).

## What the draft fills, and what it deliberately leaves empty

Filled from the saved computation: form constants fixed by the schema, salary and other-sources income, gross total
income, Chapter VI-A total, total income, rebate, cess, tax on total income, taxes paid by head (only when the credits
reconcile to what the engine applied), payable or refund as separate non-negative amounts, regime flag.

Filled from identity (only for roles that can write client data or approve returns): PAN, name, date of birth,
employer category, address, mobile, email, bank accounts, representative flag, due date from a confirmed fact.

Left empty and reported with a reason:

- **Rounding.** The form wants whole rupees. A value with paise is not rounded; it is reported
  `ROUNDING_POLICY_REQUIRED` until section 288A/288B text (B-08) is archived and a rounding policy is approved.
- **Interest and gross liability.** Never written as zero when not computed. The engine's gross liability includes
  interest and the form's does not, so it is not copied across.
- **Net salary and the section 16 deduction**, per-section Chapter VI-A amounts, section 89 relief.
- **`ReturnFileSec`** (the code list for the filing section) — needs CA mapping.
- **Verification** (declaration, capacity, place) — the assessee's act at filing.
- **Software ID and digest** (`CreationInfo`) — department-issued; the product has none.

## Protection of identity data

- Identity is stored as one AES-256-GCM encrypted document (`taxpayer_identities`); the client row keeps PAN, email
  and mobile as before. Row-level security scopes both to the firm.
- Reading or writing identity needs `client:write`; read-only roles and reviewers cannot call the identity endpoint.
- The draft decrypts PAN, email, mobile and the identity document **only inside the server** and only for roles that can
  write client data or approve returns. Everyone else still gets the draft with those sections reported as gaps.
- Every payload returned to a browser has PAN, mobile, email and account numbers masked. The package hash is always
  taken over the unmasked payload, so masking never changes it. The unmasked payload exists only in memory and, for a
  frozen package, as ciphertext.
- A frozen package stores `payload_json = NULL` (enforced by a CHECK constraint) and `payload_ciphertext`.

## Maker-checker (R13) as implemented

- A package is immutable (trigger); a changed payload is a new, higher version and supersedes the earlier one.
- A review names the payload hash. The database trigger rejects: a hash that does not match, a review by the preparer,
  a review of a superseded version, a second approving review, and a filing approval of a review draft.
- Reviews are append-only (trigger); the application role has no DELETE privilege on these tables.
- Because the review names the earlier hash, **a payload change cannot inherit an earlier review**.
- A review acknowledgement is labelled as such everywhere ("not a filing approval") and unlocks nothing.

## Audit trail

Every write and every server-side decrypt of identity or package data is recorded in `audit_events` with the actor, the
purpose and hashes or versions only, never a value: `IDENTITY_RECORDED`, `IDENTITY_UPDATED`, `IDENTITY_REVEALED`
(reason `IDENTITY_PAGE`, `RETURN_DRAFT` or `RETURN_FREEZE`), `PACKAGE_FROZEN`, `PACKAGE_PAYLOAD_REVEALED`,
`PACKAGE_REVIEWED` and `PACKAGE_FILING_APPROVAL_REFUSED`. Writes are audited in the same transaction as the change.
The package list never decrypts a payload.

## Keys

Ciphertext carries the id of the key that made it. `FIELD_ENCRYPTION_KEY_ID` names the current key and
`FIELD_ENCRYPTION_KEYS_RETIRED` (`id:base64key,…`) lists older keys that must still decrypt. A ciphertext whose key is not
configured cannot be read. Because frozen packages are immutable, **their key must stay configured for as long as they
exist**, and `FIELD_FINGERPRINT_KEY` must never change. When keys or the database are unavailable the API answers 503
with no key detail and logs the cause. There is no re-encryption tool yet and no escrow or recovery procedure; that is
tracked under OPS-001 and exit checklist item B5.

## Re-freezing

Freezing reuses an existing package only while it is the newest version of the case. If a draft returns to an earlier
payload (an edit that is reverted), a new, unreviewed version with the same hash is stored (migration `013`), so the
current draft always has a reviewable package.

## Limits

- Candidate mapping and candidate schema; no statutory rule release, no CA-approved golden case.
- Only the structural (Draft-04) schema check runs. The department's business-rule validation is not implemented.
- Representative assessees, a second address and non-individual returns are not drafted.
- Facts hold due and filing dates but the return-filing section code is not derived.
- Bank-account validation is by shape only; the IFSC is not checked against a directory.
- Tested against synthetic data only; no real client data was used.

## CA review needed

Gate A (the mapping in `itr1-ay2026-27.ts`), the effect of Finance Act 2026 clauses 5 and 6 on the due date and the
`ReturnFileSec` code list (see `docs/statutory/FA2026_APPLICABILITY_REGISTER.md`), the treatment of each left-empty field above, the state and country code
handling, and whether the `UseForRefund` string enumeration and the `AsseseeRepFlg` default are right for the form.
