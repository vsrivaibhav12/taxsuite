-- SVMD TaxSuite - migration 011: encrypted taxpayer identity for return preparation
--
-- ITR-1 needs a date of birth, father's name, a structured address, an employer
-- category and bank accounts. taxpayer_profiles.profile_json is stored in the
-- clear and rejects identifiers by design, so these values live in their own
-- table, encrypted as a single JSON document with the application field
-- protector (never in the database as plaintext). PAN, email and mobile stay on
-- the client row where they are already protected.
--
-- One row per client. Writes use optimistic concurrency on updated_at.

CREATE TABLE taxpayer_identities (
  client_id UUID PRIMARY KEY REFERENCES clients(id),
  identity_ciphertext TEXT NOT NULL CHECK (length(identity_ciphertext) > 0),
  key_id TEXT NOT NULL,
  updated_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER taxpayer_identities_set_updated_at
  BEFORE UPDATE ON taxpayer_identities
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE taxpayer_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE taxpayer_identities FORCE ROW LEVEL SECURITY;
CREATE POLICY taxpayer_identities_tenant ON taxpayer_identities
  USING (
    EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = client_id AND c.firm_id = app_current_firm_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = client_id AND c.firm_id = app_current_firm_id()
    )
  );
