-- SVMD TaxSuite - migration 013: allow re-freezing a draft that returns to an earlier payload
--
-- Migration 012 made (calculation_run_id, payload_sha256) unique, so freezing a
-- payload that had been frozen before always returned the old row. After an edit
-- and a revert that old row is already superseded: it cannot be reviewed, and no
-- reviewable package existed for the current draft.
--
-- The uniqueness belongs to "the latest version", not to the payload hash. A
-- version number is already unique per case, so dropping the hash constraint
-- loses no integrity: the application reuses a matching row only while it is the
-- newest version, and otherwise stores a new, unreviewed version with the same
-- hash. Reviews name a package id, so an earlier review never carries over.

ALTER TABLE return_packages
  DROP CONSTRAINT return_packages_run_payload_unique;

CREATE INDEX idx_return_packages_run_payload
  ON return_packages (calculation_run_id, payload_sha256);
