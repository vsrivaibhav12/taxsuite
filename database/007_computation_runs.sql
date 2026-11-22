-- SVMD TaxSuite - migration 007: computation runs and maker-checker approvals
-- Version: 007 | Date: 2026-11-22
--
-- A calculation run is an immutable record of one deterministic engine run.
-- It pins the snapshot, release, engine version, mode and result hash. A new
-- run for the same case supersedes the previous one and invalidates any active
-- approval, because an approval is bound to one exact payload.
--
-- The existing `rule_release_id` FK stays for statutory releases. An
-- engineering test release has no row in `rule_releases`, is recorded with
-- release_kind = 'ENGINEERING_TEST', and can only ever produce
-- result_status = 'NOT_A_TAX_RESULT' with an engineering acknowledgement,
-- never a statutory CA approval.

-- The run table was never written before this migration (no API existed).
-- Refuse to guess provenance for rows that would predate snapshot pinning.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM calculation_runs) THEN
    RAISE EXCEPTION
      'migration 007 cannot backfill calculation_runs rows created before snapshot pinning';
  END IF;
END $$;

ALTER TABLE calculation_runs
  ALTER COLUMN rule_release_id DROP NOT NULL;

ALTER TABLE calculation_runs
  ADD COLUMN release_code TEXT NOT NULL,
  ADD COLUMN release_sha256 TEXT NOT NULL,
  ADD COLUMN release_kind TEXT NOT NULL,
  ADD COLUMN result_status TEXT NOT NULL,
  ADD COLUMN computation_mode TEXT NOT NULL,
  ADD COLUMN snapshot_id UUID NOT NULL REFERENCES input_snapshots(id),
  ADD COLUMN snapshot_sha256 TEXT NOT NULL,
  ADD COLUMN framework law_framework NOT NULL,
  ADD COLUMN period_code TEXT NOT NULL,
  ADD COLUMN run_sequence INTEGER NOT NULL,
  ADD COLUMN request_key TEXT NOT NULL,
  ADD COLUMN computed_at TIMESTAMPTZ NOT NULL,
  ADD COLUMN superseded_by_id UUID REFERENCES calculation_runs(id);

ALTER TABLE calculation_runs
  ADD CONSTRAINT calculation_runs_release_sha256_format
    CHECK (release_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT calculation_runs_snapshot_sha256_format
    CHECK (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT calculation_runs_request_key_format
    CHECK (request_key ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT calculation_runs_release_kind_check
    CHECK (release_kind IN ('ENGINEERING_TEST', 'STATUTORY')),
  ADD CONSTRAINT calculation_runs_result_status_check
    CHECK (result_status IN ('STATUTORY', 'NOT_A_TAX_RESULT')),
  ADD CONSTRAINT calculation_runs_mode_check
    CHECK (computation_mode IN ('FINAL', 'PREVIEW')),
  ADD CONSTRAINT calculation_runs_sequence_positive
    CHECK (run_sequence > 0),
  ADD CONSTRAINT calculation_runs_release_reference
    CHECK (
      (release_kind = 'ENGINEERING_TEST' AND rule_release_id IS NULL)
      OR (release_kind = 'STATUTORY' AND rule_release_id IS NOT NULL)
    ),
  ADD CONSTRAINT calculation_runs_result_status_consistency
    CHECK (
      (release_kind = 'ENGINEERING_TEST' AND result_status = 'NOT_A_TAX_RESULT')
      OR release_kind = 'STATUTORY'
    ),
  ADD CONSTRAINT calculation_runs_no_self_supersede
    CHECK (superseded_by_id IS NULL OR superseded_by_id <> id),
  ADD CONSTRAINT calculation_runs_case_sequence_unique
    UNIQUE (tax_case_id, run_sequence),
  ADD CONSTRAINT calculation_runs_case_request_unique
    UNIQUE (tax_case_id, request_key);

CREATE INDEX idx_calculation_runs_case_sequence
  ON calculation_runs (tax_case_id, run_sequence DESC);

CREATE TABLE calculation_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  calculation_run_id UUID NOT NULL REFERENCES calculation_runs(id),
  tax_case_id UUID NOT NULL REFERENCES tax_cases(id),
  approval_kind TEXT NOT NULL CHECK (
    approval_kind IN ('ENGINEERING_ACKNOWLEDGEMENT', 'STATUTORY_APPROVAL')
  ),
  decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
  approver_id UUID NOT NULL REFERENCES app_users(id),
  snapshot_sha256 TEXT NOT NULL CHECK (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  release_sha256 TEXT NOT NULL CHECK (release_sha256 ~ '^[0-9a-f]{64}$'),
  output_sha256 TEXT NOT NULL CHECK (output_sha256 ~ '^[0-9a-f]{64}$'),
  decision_note TEXT NOT NULL CHECK (length(btrim(decision_note)) >= 5),
  decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  invalidated_at TIMESTAMPTZ,
  invalidation_reason TEXT,
  CHECK (
    (invalidated_at IS NULL AND invalidation_reason IS NULL)
    OR (invalidated_at IS NOT NULL AND invalidation_reason IS NOT NULL)
  )
);

CREATE INDEX idx_calculation_approvals_run
  ON calculation_approvals (calculation_run_id, decided_at DESC);

-- An approval names the exact run payload. The trigger rejects a mismatched
-- hash, a superseded or failed run, a second active approval, self-approval and
-- an engineering/statutory kind that does not match the run's result status.
CREATE OR REPLACE FUNCTION taxsuite_guard_calculation_approval() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  run calculation_runs%ROWTYPE;
BEGIN
  SELECT * INTO run FROM calculation_runs WHERE id = NEW.calculation_run_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'calculation run % does not exist', NEW.calculation_run_id;
  END IF;
  IF run.tax_case_id <> NEW.tax_case_id THEN
    RAISE EXCEPTION 'approval case % does not match run case %', NEW.tax_case_id, run.tax_case_id;
  END IF;
  IF run.superseded_by_id IS NOT NULL THEN
    RAISE EXCEPTION 'calculation run % is superseded and cannot be approved', run.id;
  END IF;
  IF run.computation_status <> 'SUCCEEDED' THEN
    RAISE EXCEPTION 'calculation run % did not succeed and cannot be approved', run.id;
  END IF;
  IF NEW.snapshot_sha256 <> run.snapshot_sha256
     OR NEW.release_sha256 <> run.release_sha256
     OR NEW.output_sha256 <> run.output_sha256 THEN
    RAISE EXCEPTION 'approval hashes do not match calculation run %', run.id;
  END IF;
  IF run.created_by IS NOT NULL AND NEW.approver_id = run.created_by THEN
    RAISE EXCEPTION 'the maker of calculation run % cannot approve it', run.id;
  END IF;
  IF run.result_status = 'STATUTORY' AND NEW.approval_kind <> 'STATUTORY_APPROVAL' THEN
    RAISE EXCEPTION 'statutory run % requires a statutory approval', run.id;
  END IF;
  IF run.result_status = 'NOT_A_TAX_RESULT' AND NEW.approval_kind <> 'ENGINEERING_ACKNOWLEDGEMENT' THEN
    RAISE EXCEPTION 'run % is not a tax result and accepts only an engineering acknowledgement', run.id;
  END IF;
  IF NEW.decision = 'APPROVED' AND EXISTS (
    SELECT 1
      FROM calculation_approvals a
     WHERE a.calculation_run_id = NEW.calculation_run_id
       AND a.decision = 'APPROVED'
       AND a.invalidated_at IS NULL
  ) THEN
    RAISE EXCEPTION 'calculation run % already has an active approval', run.id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER calculation_approvals_guard
  BEFORE INSERT ON calculation_approvals
  FOR EACH ROW EXECUTE FUNCTION taxsuite_guard_calculation_approval();

-- A run is immutable. Only `superseded_by_id` may be set, and only once.
CREATE OR REPLACE FUNCTION taxsuite_calculation_runs_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'calculation_runs rows are immutable; create a new run instead';
  END IF;
  IF NEW.id <> OLD.id
     OR NEW.tax_case_id <> OLD.tax_case_id
     OR NEW.rule_release_id IS DISTINCT FROM OLD.rule_release_id
     OR NEW.release_code <> OLD.release_code
     OR NEW.release_sha256 <> OLD.release_sha256
     OR NEW.release_kind <> OLD.release_kind
     OR NEW.result_status <> OLD.result_status
     OR NEW.computation_mode <> OLD.computation_mode
     OR NEW.snapshot_id <> OLD.snapshot_id
     OR NEW.snapshot_sha256 <> OLD.snapshot_sha256
     OR NEW.engine_version <> OLD.engine_version
     OR NEW.input_snapshot::text <> OLD.input_snapshot::text
     OR NEW.input_sha256 <> OLD.input_sha256
     OR NEW.output_snapshot::text IS DISTINCT FROM OLD.output_snapshot::text
     OR NEW.output_sha256 IS DISTINCT FROM OLD.output_sha256
     OR NEW.computation_status <> OLD.computation_status
     OR NEW.warning_count <> OLD.warning_count
     OR NEW.error_count <> OLD.error_count
     OR NEW.run_sequence <> OLD.run_sequence
     OR NEW.request_key <> OLD.request_key
     OR NEW.computed_at <> OLD.computed_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at <> OLD.created_at
  THEN
    RAISE EXCEPTION 'calculation run % is immutable', OLD.id;
  END IF;
  IF OLD.superseded_by_id IS NOT NULL AND NEW.superseded_by_id IS DISTINCT FROM OLD.superseded_by_id THEN
    RAISE EXCEPTION 'calculation run % was already superseded', OLD.id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER calculation_runs_immutable
  BEFORE UPDATE OR DELETE ON calculation_runs
  FOR EACH ROW EXECUTE FUNCTION taxsuite_calculation_runs_immutable();

-- Approvals are append-only; only the invalidation stamps may be added.
CREATE OR REPLACE FUNCTION taxsuite_calculation_approvals_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'calculation_approvals rows are append-only';
  END IF;
  IF OLD.invalidated_at IS NOT NULL THEN
    RAISE EXCEPTION 'calculation approval % is already invalidated', OLD.id;
  END IF;
  IF NEW.id <> OLD.id
     OR NEW.calculation_run_id <> OLD.calculation_run_id
     OR NEW.tax_case_id <> OLD.tax_case_id
     OR NEW.approval_kind <> OLD.approval_kind
     OR NEW.decision <> OLD.decision
     OR NEW.approver_id <> OLD.approver_id
     OR NEW.snapshot_sha256 <> OLD.snapshot_sha256
     OR NEW.release_sha256 <> OLD.release_sha256
     OR NEW.output_sha256 <> OLD.output_sha256
     OR NEW.decision_note <> OLD.decision_note
     OR NEW.decided_at <> OLD.decided_at
     OR NEW.invalidated_at IS NULL
  THEN
    RAISE EXCEPTION 'calculation approval % is append-only', OLD.id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER calculation_approvals_append_only
  BEFORE UPDATE OR DELETE ON calculation_approvals
  FOR EACH ROW EXECUTE FUNCTION taxsuite_calculation_approvals_append_only();

-- Inserting a new run for a case supersedes the previous one and invalidates
-- any active approval. Approval therefore never outlives the run it names.
CREATE OR REPLACE FUNCTION taxsuite_supersede_calculation_runs() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE calculation_runs
     SET superseded_by_id = NEW.id
   WHERE tax_case_id = NEW.tax_case_id
     AND id <> NEW.id
     AND superseded_by_id IS NULL;

  UPDATE calculation_approvals
     SET invalidated_at = now(),
         invalidation_reason = 'SUPERSEDED_BY_NEW_CALCULATION_RUN'
   WHERE tax_case_id = NEW.tax_case_id
     AND invalidated_at IS NULL;

  RETURN NEW;
END $$;

CREATE TRIGGER calculation_runs_supersede
  BEFORE INSERT ON calculation_runs
  FOR EACH ROW EXECUTE FUNCTION taxsuite_supersede_calculation_runs();

ALTER TABLE calculation_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE calculation_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY calculation_approvals_tenant ON calculation_approvals
  USING (
    EXISTS (
      SELECT 1 FROM tax_cases c
      WHERE c.id = tax_case_id AND c.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM tax_cases c
      WHERE c.id = tax_case_id AND c.firm_id = app_current_firm_id()
    )
  );

COMMENT ON TABLE calculation_runs IS
  'Immutable deterministic engine runs pinned to a snapshot, release and result hash.';
COMMENT ON TABLE calculation_approvals IS
  'Append-only maker-checker decisions bound to one calculation run payload hash.';
