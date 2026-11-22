# Wave 2 checkpoint — 21 November 2026

Scope: rule-release infrastructure (Wave 2A) and the deterministic computation
core for the first ITR-1 slice (Wave 2B), under the Wave 2 directive of
21 November 2026. No statutory value, no legal interpretation and no expected
tax result was invented in this cycle.

Full detail: `docs/WAVE2_RULE_RELEASES.md`, `docs/WAVE2_TAX_ENGINE.md`.
Current overall state: `docs/PROJECT_STATUS.md`.

## Delivered

| Area | Artefact |
| --- | --- |
| Rule metadata contract | `IMPLEMENTED` state added; no second rule format introduced |
| Release envelope | `packages/tax-rules/src/rule-release.schema.json`, `releases/<release_code>.yml`, `RELEASE_TEMPLATE.yml` |
| Release validation | archived-source SHA-256, citation/effective-date containment, CA approval scopes, golden-fixture gate, immutability and downgrade locks |
| Version comparison | `compareReleases()` with parameter/source changes and `requiresCaReview` |
| Engine binding | `toRuleBundle()`, `toEffectiveRelease()`, `sourceManifestHash()`; routing selects only APPROVED/RELEASED |
| Computation | `computeTaxCase()` and modules for salary, other sources, deductions, slabs, rebate, surcharge, cess, interest, credits and regime comparison |
| Traceability | Every material amount traced; blockers for missing/uncited/stale parameters and unsupported income |
| Synthetic regression | `ENGINE-SYNTHETIC-001` (hand-derived, engineering-only, non-promotable) |
| Golden-case intake | `GOLD-AY2026-ITR-1-001` reserved as `DRAFT` with `INTAKE.md` |
| Documentation | `docs/WAVE2_RULE_RELEASES.md`, `docs/WAVE2_TAX_ENGINE.md`, updated status/backlog |

## Runtime evidence

- `pnpm build` 15/15, `pnpm typecheck` 24/24, `pnpm lint` clean, `pnpm format:check` clean.
- `pnpm validate:rules` passes (schema-enforced; no rule or release files yet).
- `pnpm validate:fixtures` passes (1 DRAFT slot, 0 approved).
- `pnpm validate:openapi` passes.
- `pnpm verify` passes: embedded PostgreSQL 16.15, migrations 001–006, restricted-role
  bootstrap, every gate and DB suite as `taxsuite_app` / `taxsuite_worker`.
- Tests: 11 packages, 50 files, 332 passed, 1 skipped. New this cycle: tax-engine 79
  (was 18), tax-rules 26 (was 13).

## What cannot be claimed

- No statutory AY 2026-27 release exists. The 1961 Act consolidated text, Finance
  Act 2026 and Rules are recorded as URLs only; archived bytes and hashes are absent,
  so validation rejects any release citing them.
- No CA-approved golden case exists, so no engine output is a verified tax result.
  `GOLD-AY2026-ITR-1-001` contains no documents and no expected values.
- House property, capital gains, PGBP, loss set-off, elections and exemption
  computation are blocked, not approximated.
- No ITR-1 adapter was built; it waits for the exact schema/validation evidence and
  CA approval required by the directive.

## External actions required

1. CA owner: return the `GOLD-AY2026-ITR-1-001` pack (anonymised documents, official
   utility computation, signed expected results, permission reference).
2. CA reviewer: sign the legal-source interpretation, calculation contract and release
   approval once a candidate release is prepared.
3. Archive and hash the controlling statute, Finance Act and Rules so a release can
   cite verified bytes.
4. Confirm the ITR-1 utility/schema/validation release combination for the expected
   result.

## Next

Prepare the first candidate release envelope as a `DRAFT` from the CA's source pack,
run `compareReleases` for the CA change note, then execute the golden case against the
engine only after the approved release and fixture exist. Adapter work starts after
the milestone computation is CA-verified.
