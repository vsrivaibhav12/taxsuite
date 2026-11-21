-- SVMD TaxSuite - server-managed sessions and OIDC identity binding
-- Version: 003 | Date: 2026-11-21
--
-- Sessions are server-side records. Only SHA-256 hashes of the opaque session
-- token and CSRF token are stored; the browser receives HttpOnly/SameSite
-- cookies. Session lookup happens before a tenant is known, so user_sessions is
-- not tenant-scoped; it is reachable only by the application role and never
-- exposed through an API.
--
-- Roles are resolved from firm_memberships on every request. The SECURITY
-- DEFINER helper is the one legitimate cross-firm read, used only at login to
-- discover which firm(s) an authenticated identity belongs to.

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS oidc_subject TEXT;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS oidc_realm TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS app_users_oidc_identity
  ON app_users (oidc_realm, oidc_subject)
  WHERE oidc_subject IS NOT NULL;

CREATE TABLE user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES app_users(id),
  firm_id UUID NOT NULL REFERENCES firms(id),
  token_hash TEXT NOT NULL UNIQUE,
  csrf_hash TEXT NOT NULL,
  idp_subject TEXT NOT NULL,
  idp_realm TEXT NOT NULL,
  mfa_satisfied BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CHECK (expires_at > created_at),
  CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CHECK (csrf_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX idx_user_sessions_user ON user_sessions(user_id, expires_at);
CREATE INDEX idx_user_sessions_active ON user_sessions(token_hash) WHERE revoked_at IS NULL;

ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY user_sessions_tenant ON user_sessions
  USING (firm_id = app_current_firm_id())
  WITH CHECK (firm_id = app_current_firm_id());

-- Login-time membership discovery. Runs as the migration owner because the
-- caller is not yet tenant-scoped. It returns only identity-to-firm bindings.
CREATE OR REPLACE FUNCTION app_user_active_memberships(p_user_id uuid)
RETURNS TABLE (firm_id uuid, role_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.firm_id, m.role_code
    FROM firm_memberships m
   WHERE m.user_id = p_user_id AND m.is_active
$$;

REVOKE ALL ON FUNCTION app_user_active_memberships(uuid) FROM PUBLIC;

-- Session lookup happens before the tenant is known (the session row itself
-- names the firm). This narrow definer function is the only pre-tenant read.
CREATE OR REPLACE FUNCTION app_session_by_token_hash(p_hash text)
RETURNS TABLE (
  id uuid, user_id uuid, firm_id uuid, csrf_hash text, idp_subject text, idp_realm text,
  mfa_satisfied boolean, created_at timestamptz, last_seen_at timestamptz,
  expires_at timestamptz, revoked_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.user_id, s.firm_id, s.csrf_hash, s.idp_subject, s.idp_realm,
         s.mfa_satisfied, s.created_at, s.last_seen_at, s.expires_at, s.revoked_at
    FROM user_sessions s
   WHERE s.token_hash = p_hash
$$;

REVOKE ALL ON FUNCTION app_session_by_token_hash(text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'taxsuite_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON user_sessions TO taxsuite_app;
    GRANT EXECUTE ON FUNCTION app_user_active_memberships(uuid) TO taxsuite_app;
    GRANT EXECUTE ON FUNCTION app_session_by_token_hash(text) TO taxsuite_app;
  END IF;
END $$;

-- Both helper functions are SECURITY DEFINER and read FORCE-RLS tables. Their
-- owner must bypass RLS or every login lookup silently returns no rows.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION
      'Migration role % must be superuser or have BYPASSRLS for the SECURITY DEFINER auth lookups',
      current_user;
  END IF;
END $$;

COMMENT ON TABLE user_sessions IS
  'Opaque server sessions. Token and CSRF values are stored as SHA-256 hashes only.';
COMMENT ON FUNCTION app_user_active_memberships(uuid) IS
  'Login-time membership lookup; the only cross-firm read used before a tenant is selected.';
COMMENT ON FUNCTION app_session_by_token_hash(text) IS
  'Pre-tenant session lookup by hashed opaque token; returns no token value.';
