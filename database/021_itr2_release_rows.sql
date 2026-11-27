-- ITR-2 AY 2026-27 form-schema and adapter release rows, owner-unverified (same arrangement as
-- migrations 019 and 020): approved_by stays NULL so the release shows as not yet verified.
INSERT INTO form_schema_releases (
  id, framework, tax_period_code, form_code, utility_version, schema_version, schema_dialect,
  schema_object_key, schema_sha256, official_source_url, downloaded_at, is_approved
) VALUES (
  'c1d0f0a0-0000-4000-8000-000000000021', 'ACT_1961', 'AY2026-27', 'ITR-2', '1.5', 'V1.2',
  'draft-04', 'knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_2/ITR-2_2026_Main_V1.2.json',
  '4e34389cb1cb1a0d9261fc6db8594d9bdfaf761f13d4af6b84c1862510e2aeeb',
  'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-08/ITR-2_2026_Main_V1.2.json',
  TIMESTAMPTZ '2026-11-15 00:00:00+00', TRUE
) ON CONFLICT DO NOTHING;

INSERT INTO adapter_releases (
  id, form_schema_release_id, adapter_version, package_version, supported_engine_version, status
) VALUES (
  'c1d0f0a0-0000-4000-8000-000000000022', 'c1d0f0a0-0000-4000-8000-000000000021',
  '0.2.0-owner-unverified', 'ITR-2/AY2026-27/1', '0.1.0', 'APPROVED'
) ON CONFLICT DO NOTHING;
