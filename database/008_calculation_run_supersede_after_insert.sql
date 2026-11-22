-- SVMD TaxSuite - migration 008: supersede calculation runs after insert
-- Version: 008 | Date: 2026-11-22
--
-- Migration 007 installed the supersede trigger BEFORE INSERT, but
-- superseded_by_id has a foreign key to calculation_runs(id). Setting that
-- reference before the new row exists violates the FK. Moving the trigger to
-- AFTER INSERT keeps the same one-transaction supersede/invalidate behaviour
-- with a row that is already present.

DROP TRIGGER IF EXISTS calculation_runs_supersede ON calculation_runs;

CREATE TRIGGER calculation_runs_supersede
  AFTER INSERT ON calculation_runs
  FOR EACH ROW EXECUTE FUNCTION taxsuite_supersede_calculation_runs();
