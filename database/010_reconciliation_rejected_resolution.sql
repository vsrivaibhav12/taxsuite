-- SVMD TaxSuite - migration 010: allow a reviewer to reject a reconciliation item
--
-- The reviewer discrepancy queue offers accept, correct, reject and escalate.
-- Items already carry ACCEPTED, CORRECTED, WAIVED and ESCALATED; REJECTED is the
-- missing outcome (the imported value is refused). The column that holds the
-- structured detail of an item (item_data) already exists and is unchanged.

ALTER TABLE reconciliation_items
  DROP CONSTRAINT IF EXISTS reconciliation_items_resolution_code_check;

ALTER TABLE reconciliation_items
  ADD CONSTRAINT reconciliation_items_resolution_code_check
  CHECK (
    resolution_code IS NULL OR
    resolution_code IN ('ACCEPTED','CORRECTED','WAIVED','ESCALATED','REJECTED')
  );
