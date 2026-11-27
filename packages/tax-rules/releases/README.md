# Rule releases

A release is the only parameter bundle the tax engine may compute from. One file
per release, named `<release_code>.yml`, validated against
`../src/rule-release.schema.json` by `pnpm validate:rules`. Authoring template:
`../RELEASE_TEMPLATE.yml`. Full lifecycle, CA workflow and rollback procedure:
`docs/WAVE2_RULE_RELEASES.md`.

## Rules of the directory

- Every `.yml` here is validated. Never place a template or scratch file here.
- Parameter values are cited to a legal source that exists in
  `knowledge-base/10_Source_Register/source_manifest.json` with a matching
  SHA-256 of the archived bytes. An unarchived source blocks the release.
- `DECIMAL` parameters are plain decimal strings. JSON numbers and exponents are
  rejected so a value can never change meaning silently.
- `APPROVED`/`RELEASED` require a `CA_REVIEWER` approval whose `scope` is
  `RELEASE`. `RELEASED` additionally requires at least one CA-approved golden
  fixture (`status: APPROVED` in `packages/qa-fixtures/cases`).
- Approved and released bundles are hash-locked in `release-lock.json` by
  `pnpm --filter @taxsuite/tax-rules lock:releases`. Editing a locked file fails
  validation (R7). Issue a new release instead.
- Releases that live in code (currently `ACT1961.AY2026-27.R1` in `packages/tax-engine`) are hash-locked in
  `code-release-lock.json` by `pnpm --filter @taxsuite/tax-rules lock:code-releases`. `validate:rules` and a unit
  test fail when the bundle differs from its lock (R7). While a release is `owner_verified: false` the lock may be
  re-recorded after an intended change; once the owner sets it to true, any change needs a new release code.
- Withdrawing a release means setting `status: WITHDRAWN` with `withdrawn_at`
  and `withdraw_reason`, then re-locking. The engine refuses to compute from a
  withdrawn or superseded bundle because routing only selects APPROVED or
  RELEASED.

## Current legal-source status (21 November 2026)

The consolidated Income-tax Act, 1961 text, the Finance Act 2026 and the
Income-tax Rules applicable to AY 2026-27 are recorded in the source manifest
as URLs only; the archived bytes are not in the knowledge base. Any release
citing them therefore fails validation with "source ... is not archived". No
real AY 2026-27 release can exist until a CA reviewer supplies archived,
hashed source bytes and signs the interpretation, calculation and expected
results. Engineering tests use `ENGINE-TEST-NON-STATUTORY` bundles built in code
(`packages/tax-engine/src/computation/test-support.ts`), which never enter this
directory.
