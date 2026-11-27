-- AY 2026-27 rule release R1 (owner-unverified). The parameters live in the
-- tax engine bundle (packages/tax-engine/src/ay2026-27-release.ts); this row is
-- the reference every STATUTORY calculation run points at. Verification status
-- is tracked in docs/VERIFICATION_REGISTER.md, not here.
INSERT INTO rule_releases (
  id, framework, release_code, release_status, income_period_start, income_period_end,
  effective_from, effective_to, source_manifest, engine_compatibility
) VALUES (
  '1d48adc8-aa7e-4748-b7b6-e81f29249268', 'ACT_1961', 'ACT1961.AY2026-27.R1', 'APPROVED',
  DATE '2025-04-01', DATE '2026-03-31', DATE '2025-04-01', DATE '2026-03-31',
  '[{"title":"Income-tax Act, 1961 as amended by the Finance Act 2025","status":"OWNER_UNVERIFIED"}]'::jsonb,
  '^0.1.0'
) ON CONFLICT (id) DO NOTHING;
