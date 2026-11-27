-- ITR-1 AY 2026-27 form-schema and adapter release rows, owner-unverified.
--
-- A FILING_PACKAGE needs both rows (migration 012). They are seeded here so the
-- freeze can promote a statutory, schema-valid draft. approved_by stays NULL:
-- that is how the application recognises a release the owner has not verified
-- yet (docs/VERIFICATION_REGISTER.md), and it shows the UNVERIFIED marker.
INSERT INTO form_schema_releases (
  id, framework, tax_period_code, form_code, utility_version, schema_version, schema_dialect,
  schema_object_key, schema_sha256, official_source_url, downloaded_at, is_approved
) VALUES (
  'c1d0f0a0-0000-4000-8000-000000000001', 'ACT_1961', 'AY2026-27', 'ITR-1', '1.2.5', 'V1.1',
  'draft-04', 'knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1/ITR-1_2026_Main_V1.1.json',
  '6a0ef9f64065431879dcc724869d8455a640bcf11279d1818eb19f11448ce763',
  'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-06/ITR-1_2026_Main_V1.1.json',
  TIMESTAMPTZ '2026-11-15 00:00:00+00', TRUE
) ON CONFLICT DO NOTHING;

INSERT INTO adapter_releases (
  id, form_schema_release_id, adapter_version, package_version, supported_engine_version, status
) VALUES (
  'c1d0f0a0-0000-4000-8000-000000000002', 'c1d0f0a0-0000-4000-8000-000000000001',
  '0.2.0-owner-unverified', 'ITR-1/AY2026-27/1', '0.1.0', 'APPROVED'
) ON CONFLICT DO NOTHING;
