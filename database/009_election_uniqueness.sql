-- One active election per client, tax period and election code.
--
-- tax_elections is recorded at client + tax period scope, and a case for that
-- client and period is the workspace that reads it. Changing an election is an
-- update of the existing row (version + tax_input_revisions), never a second
-- row, so a second active election for the same code is a data error.
CREATE UNIQUE INDEX IF NOT EXISTS ux_tax_elections_client_period_code
  ON tax_elections (client_id, tax_period_id, election_code);
