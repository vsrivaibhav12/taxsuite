-- SVMD TaxSuite - migration 012: frozen return review packages and hash-bound reviews
--
-- A review package freezes one ITR draft (the exact payload, hashed) so a reviewer
-- reviews a fixed artefact. return_packages and return_approvals were never
-- written before this migration. The same pattern as migration 007 applies:
--
--  * While the schema release is a CANDIDATE and the run is not a statutory
--    result, a package is a REVIEW_DRAFT. A reviewer can only record a
--    REVIEW_ACKNOWLEDGEMENT, never a FILING_APPROVAL, and nothing is exportable.
--  * A FILING_PACKAGE needs approved schema and adapter release rows and is the
--    only kind that can receive a FILING_APPROVAL. None can be created yet.
--  * The payload contains identity data, so it is stored encrypted
--    (payload_ciphertext) and payload_json stays NULL for a review draft.
--  * Packages and reviews are immutable. A changed payload is a new package
--    version, which supersedes the earlier one; an earlier review does not carry
--    over because it names the earlier payload hash.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM return_packages) OR EXISTS (SELECT 1 FROM return_approvals) THEN
    RAISE EXCEPTION 'migration 012 cannot backfill return packages created before review pinning';
  END IF;
END $$;

ALTER TABLE return_packages
  ALTER COLUMN form_schema_release_id DROP NOT NULL,
  ALTER COLUMN adapter_release_id DROP NOT NULL;

ALTER TABLE return_packages
  ADD COLUMN package_kind TEXT NOT NULL,
  ADD COLUMN form_code TEXT NOT NULL,
  ADD COLUMN adapter_version TEXT NOT NULL,
  ADD COLUMN schema_pin_id TEXT NOT NULL,
  ADD COLUMN schema_version TEXT NOT NULL,
  ADD COLUMN schema_sha256 TEXT NOT NULL,
  ADD COLUMN schema_approval_status TEXT NOT NULL,
  ADD COLUMN calculation_output_sha256 TEXT NOT NULL,
  ADD COLUMN result_status TEXT NOT NULL,
  ADD COLUMN payload_ciphertext TEXT,
  ADD COLUMN key_id TEXT,
  ADD COLUMN mapping JSONB NOT NULL,
  ADD COLUMN validation_issue_count INTEGER NOT NULL,
  ADD COLUMN identity_included BOOLEAN NOT NULL;

ALTER TABLE return_packages
  ADD CONSTRAINT return_packages_kind_check
    CHECK (package_kind IN ('REVIEW_DRAFT', 'FILING_PACKAGE')),
  ADD CONSTRAINT return_packages_payload_sha256_format
    CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT return_packages_schema_sha256_format
    CHECK (schema_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT return_packages_output_sha256_format
    CHECK (calculation_output_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT return_packages_schema_status_check
    CHECK (schema_approval_status IN ('CANDIDATE', 'APPROVED')),
  ADD CONSTRAINT return_packages_result_status_check
    CHECK (result_status IN ('STATUTORY', 'NOT_A_TAX_RESULT')),
  ADD CONSTRAINT return_packages_issue_count_check
    CHECK (validation_issue_count >= 0),
  -- A review draft never stores plaintext and never claims an approved release.
  ADD CONSTRAINT return_packages_review_draft_shape
    CHECK (
      package_kind <> 'REVIEW_DRAFT'
      OR (
        payload_json IS NULL
        AND payload_ciphertext IS NOT NULL
        AND key_id IS NOT NULL
        AND form_schema_release_id IS NULL
        AND adapter_release_id IS NULL
      )
    ),
  ADD CONSTRAINT return_packages_filing_package_shape
    CHECK (
      package_kind <> 'FILING_PACKAGE'
      OR (
        form_schema_release_id IS NOT NULL
        AND adapter_release_id IS NOT NULL
        AND schema_approval_status = 'APPROVED'
        AND result_status = 'STATUTORY'
        AND payload_ciphertext IS NOT NULL
      )
    ),
  -- The same frozen payload from the same run is stored once.
  ADD CONSTRAINT return_packages_run_payload_unique
    UNIQUE (calculation_run_id, payload_sha256);

-- Frozen packages never change: a new payload is a new version.
CREATE OR REPLACE FUNCTION taxsuite_return_packages_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'return_packages rows are immutable; freeze a new version instead';
END;
$$;

CREATE TRIGGER return_packages_immutable
  BEFORE UPDATE OR DELETE ON return_packages
  FOR EACH ROW EXECUTE FUNCTION taxsuite_return_packages_immutable();

ALTER TABLE return_approvals
  ADD COLUMN approval_kind TEXT NOT NULL;

ALTER TABLE return_approvals
  ADD CONSTRAINT return_approvals_kind_check
    CHECK (approval_kind IN ('REVIEW_ACKNOWLEDGEMENT', 'FILING_APPROVAL')),
  ADD CONSTRAINT return_approvals_decision_check
    CHECK (approval_status IN ('APPROVED', 'REJECTED')),
  ADD CONSTRAINT return_approvals_payload_sha256_format
    CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT return_approvals_note_length
    CHECK (decision_note IS NOT NULL AND length(btrim(decision_note)) >= 5);

CREATE INDEX idx_return_approvals_package
  ON return_approvals (return_package_id, decided_at DESC);

-- A review names the exact payload hash, cannot be made by the preparer, cannot
-- target a superseded package, and cannot be a filing approval for a draft.
CREATE OR REPLACE FUNCTION taxsuite_guard_return_approval() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pkg return_packages%ROWTYPE;
BEGIN
  SELECT * INTO pkg FROM return_packages WHERE id = NEW.return_package_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'return package % does not exist', NEW.return_package_id;
  END IF;
  IF NEW.payload_sha256 <> pkg.payload_sha256 THEN
    RAISE EXCEPTION 'review hash does not match return package %', pkg.id;
  END IF;
  IF pkg.created_by IS NOT NULL AND NEW.reviewer_id = pkg.created_by THEN
    RAISE EXCEPTION 'the preparer of return package % cannot review it', pkg.id;
  END IF;
  IF EXISTS (
    SELECT 1 FROM return_packages newer
     WHERE newer.tax_case_id = pkg.tax_case_id AND newer.package_version > pkg.package_version
  ) THEN
    RAISE EXCEPTION 'return package % is superseded and cannot be reviewed', pkg.id;
  END IF;
  IF pkg.package_kind = 'REVIEW_DRAFT' AND NEW.approval_kind <> 'REVIEW_ACKNOWLEDGEMENT' THEN
    RAISE EXCEPTION 'review draft % accepts only a review acknowledgement', pkg.id;
  END IF;
  IF pkg.package_kind = 'FILING_PACKAGE' AND NEW.approval_kind <> 'FILING_APPROVAL' THEN
    RAISE EXCEPTION 'filing package % requires a filing approval', pkg.id;
  END IF;
  IF NEW.approval_status = 'APPROVED' AND EXISTS (
    SELECT 1 FROM return_approvals a
     WHERE a.return_package_id = NEW.return_package_id AND a.approval_status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'return package % already has an approval', pkg.id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER return_approvals_guard
  BEFORE INSERT ON return_approvals
  FOR EACH ROW EXECUTE FUNCTION taxsuite_guard_return_approval();

CREATE OR REPLACE FUNCTION taxsuite_return_approvals_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'return_approvals rows are append-only';
END;
$$;

CREATE TRIGGER return_approvals_append_only
  BEFORE UPDATE OR DELETE ON return_approvals
  FOR EACH ROW EXECUTE FUNCTION taxsuite_return_approvals_append_only();
