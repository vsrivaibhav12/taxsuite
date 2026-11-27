-- ITR-4 AY 2026-27 form-schema and adapter release rows, owner-unverified.
--
-- Same arrangement as migration 019 for ITR-1: both rows are needed for a FILING_PACKAGE,
-- approved_by stays NULL so the application shows the release as not yet verified by the owner.
INSERT INTO form_schema_releases (
  id, framework, tax_period_code, form_code, utility_version, schema_version, schema_dialect,
  schema_object_key, schema_sha256, official_source_url, downloaded_at, is_approved
) VALUES (
  'c1d0f0a0-0000-4000-8000-000000000011', 'ACT_1961', 'AY2026-27', 'ITR-4', '1.2', 'V1.1',
  'draft-04', 'knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_4/ITR-4_2026_Main_V1.1.json',
  '5e9af50083ad92faa684a02ae51693189b43df16b92c1da5a184026fc5cdc2ac',
  'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-07/ITR-4_2026_Main_V1.1.json',
  TIMESTAMPTZ '2026-11-15 00:00:00+00', TRUE
) ON CONFLICT DO NOTHING;

INSERT INTO adapter_releases (
  id, form_schema_release_id, adapter_version, package_version, supported_engine_version, status
) VALUES (
  'c1d0f0a0-0000-4000-8000-000000000012', 'c1d0f0a0-0000-4000-8000-000000000011',
  '0.2.0-owner-unverified', 'ITR-4/AY2026-27/1', '0.1.0', 'APPROVED'
) ON CONFLICT DO NOTHING;
