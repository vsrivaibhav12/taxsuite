# Wave 2A — rule releases, CA approval and rollback

Status: implemented 21 November 2026. This document describes the approved
mechanism only. It does not contain statutory values: no AY 2026-27 release can
be created until the legal sources are archived and a CA reviewer signs the
interpretation, calculation and expected results.

Related: AGENTS.md (R1–R15), `knowledge-base/11_AI_Operating_Instructions/`
(`RULE_METADATA_TEMPLATE.yml`, `LEGAL_ROUTING_AND_RULE_RELEASES.md`,
`GOLDEN_CASES_AND_QA.md`), `docs/WAVE2_TAX_ENGINE.md`.

## 1. Two artefacts, one chain

| Artefact | Schema | Purpose |
| --- | --- | --- |
| Rule metadata | `packages/tax-rules/src/rule-metadata.schema.json` | Describes one rule: subject, legal sources, calculation contract, ITR form mapping, status, review. Authoring template: `knowledge-base/11_AI_Operating_Instructions/RULE_METADATA_TEMPLATE.yml`. |
| Rule release | `packages/tax-rules/src/rule-release.schema.json` | Versioned, effective-dated bundle of parameters plus the legal sources and approvals that justify them. Authoring template: `packages/tax-rules/RELEASE_TEMPLATE.yml`. |

The release envelope is an extension of the existing contract, not a competing
format: rule metadata still owns identity, interpretation and form mapping; the
release owns the exact parameter values the engine reads and the evidence that
they may be applied to a period. There is no other executable rule format.

Rule status values: `DRAFT`, `SOURCE_VERIFIED`, `CA_REVIEWED`, `IMPLEMENTED`,
`APPROVED`, `RELEASED`, `SUPERSEDED`. `IMPLEMENTED` means code exists; it says
nothing about legal correctness. The engine never computes from rule metadata —
it computes from a `RuleBundle` built from a release whose status is `APPROVED`
or `RELEASED`.

## 2. Directory and commands

```
packages/tax-rules/
  rules/<rule_id>.yml              rule metadata (validated)
  rules/release-lock.json          hash lock for RELEASED/SUPERSEDED rules
  releases/<release_code>.yml      release envelopes (validated)
  releases/release-lock.json       hash lock for APPROVED+ releases
  RELEASE_TEMPLATE.yml             authoring template (never validated)
```

| Command | Effect |
| --- | --- |
| `pnpm validate:rules` | Validates every rule and release, checks archived-source hashes, approved fixtures and both locks. |
| `pnpm --filter @taxsuite/tax-rules lock:rules` | Writes the rule hash lock. Refuses to change an existing locked hash. |
| `pnpm --filter @taxsuite/tax-rules lock:releases` | Writes the release hash lock. Refuses to change an existing locked hash. |

Validation is offline and deterministic: it reads repository files only.

## 3. Authoring a release

1. Confirm each rule file is at least `CA_REVIEWED` and names the release code in
   `rule_release_id`.
2. Copy `RELEASE_TEMPLATE.yml` to `releases/<release_code>.yml`. The file name
   must equal `release_code`.
3. Fill `legal_sources` from the source manifest. `source_sha256` is the SHA-256
   of the archived bytes (never of a web page); `provision` is the exact section
   or rule; `rule_reference` names the applicable Income-tax Rule.
4. Fill `parameters`. Each value has a `kind`, plain-language `description`, the
   `legal_provision`, the `source_id` and its own effective dates. `DECIMAL`
   values are strings; JSON numbers are rejected.
5. If the provision requires statutory rounding, add a `ROUNDING.POLICIES`
   entry naming the stage, framework/period, increment, method, paise
   treatment, legal provision, source and a CA approval with signed expected
   results. The 1961 Act §§288A/288B and the 2025 Act §516 sources, Rule 119A
   and the Rules 2026 interest-base instructions are not yet archived or
   CA-verified, so no such policy may be released today. Omit the parameter
   rather than encoding a default.
6. Record preparation in `review.prepared_by` / `prepared_at`.
7. Run `pnpm validate:rules`. Fix every reported path before requesting review.

Effective-date rules enforced by validation: a parameter may not start before
its release or its legal source, may not outlive either, and must end when its
source ends if the source is time-bounded. Source `effective_to` may not
precede the release start.

## 4. CA approval workflow

| State | Required evidence |
| --- | --- |
| `DRAFT` | Prepared by engineering/tax lead. No approval. |
| `SOURCE_VERIFIED` (rule) | Every legal source has a 64-hex SHA-256 of archived bytes. |
| `CA_REVIEWED` (rule) | Reviewer and timestamp recorded. |
| `IMPLEMENTED` (rule) | Reviewer and hash present; code exists; still not releasable law. |
| `APPROVED` (release) | At least one `CA_REVIEWER` approval with `scope: RELEASE`. Scope-specific approvals (`LEGAL_SOURCE`, `RULE_INTERPRETATION`, `EXPECTED_RESULTS`) are recorded alongside. |
| `RELEASED` (release) | `APPROVED` evidence plus `released_at` and at least one `golden_fixture_ids` entry whose fixture is `APPROVED` in `packages/qa-fixtures`. |

A released bundle additionally requires CA approvals covering `LEGAL_SOURCE`,
`RULE_INTERPRETATION` and `EXPECTED_RESULTS` — a single generic sign-off is not
enough. There is no path that bypasses these checks: the validator is wired into
the gate and the engine's routing only accepts `APPROVED`/`RELEASED` bundles.

## 5. Comparing versions

`compareReleases(before, after)` (in `packages/tax-rules/src/versioning.ts`)
returns parameter changes (`ADDED`/`REMOVED`/`CHANGED`, with `metadataOnly` when
only citations changed), legal-source hash changes, and
`requiresCaReview`. Comparing releases from different frameworks or periods
throws; comparison is for revisions of the same period. Use this to produce the
change note for a CA reviewer and to decide whether re-sign-off is needed.

## 6. Release, supersede, rollback

- A release is immutable once locked. Editing a locked file fails validation
  with "releases are immutable (R7)".
- To correct a release, create a new release with `supersedes_release_id` set to
  the old `release_id`; mark the old one `SUPERSEDED` and re-lock.
- To pull a release, set `status: WITHDRAWN` with `withdrawn_at` and
  `withdraw_reason`, then re-lock. Routing ignores withdrawn bundles, so a
  computation cannot silently fall back to it; if no other release covers the
  period, routing fails with `NO_APPROVED_RELEASE`.
- Rollback is therefore "re-point routing at an older still-effective release
  or withdraw": never by editing history, and never by reusing a release id.
- A `RELEASED` bundle may not return to `DRAFT`; the lock check rejects it.

## 7. Linking evidence to the engine

- `toRuleBundle(release, releaseId)` maps a release into the engine's
  `RuleBundle` (parameters plus per-parameter citations) and carries the
  release status through.
- `toEffectiveRelease(release)` maps it into the router's
  `EffectiveRuleRelease`.
- `sourceManifestHash(release)` produces the manifest hash stored on the release
  reference, so the exact set of cited sources is traceable.
- `selectApprovedRelease()` picks the single latest release effective on the
  case's period end; equal effective dates are an ambiguity error, never a
  silent choice.
- `ENGINE-TEST-NON-STATUTORY` bundles used by tests are constructed in code and
  cannot be written into `releases/`; every parameter source there says
  "TEST-ONLY … not statutory".

## 8. What the CA reviewer must supply

1. Archived, hashed bytes of each controlling source (Act, Finance Act, Rules,
   circulars) placed in the knowledge base and referenced from the source
   manifest.
2. A plain-language interpretation per rule, signed with reviewer and timestamp.
3. The calculation contract (inputs, outputs, rounding mode and stage) per rule.
   Where statutory rounding applies, this includes a `ROUNDING.POLICIES` entry
   with the archived provision, effective dates and independently derived
   boundary expected results.
4. Independently prepared expected results for the golden case — the engine's own
   output is never accepted as the expected result.
5. A `CA_REVIEWER` release approval once the bundle is complete.

Until all five exist, the release remains `DRAFT`/blocked and no AY 2026-27
computation can be presented as verified. The executable tests use synthetic
parameters only for arithmetic and pipeline assurance.
