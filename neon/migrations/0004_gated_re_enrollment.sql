-- R31.2: audited, gated account re-enrollment transaction.
-- Apply ONLY to the dedicated staged migration branch after 0003.
-- No actual user activation occurs. No new LOGIN, credentials or email.
-- Enrollment definer is separate from the read gateway; its protected state
-- changes are restricted to pending -> verified/active and append one audit.
-- The original archived email must match the live verified provider email.
-- The application server role deliberately receives NO EXECUTE on completion
-- until positive real-provider integration, OTP and password-reset qualification.
BEGIN;
CREATE ROLE sornio_neon_enrollment_owner NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;

GRANT sornio_neon_enrollment_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;

GRANT USAGE ON SCHEMA neon_auth,sornio_migration_private,sornio_identity TO sornio_neon_enrollment_owner;

GRANT SELECT (id,"userId",token,"expiresAt","impersonatedBy") ON neon_auth.session TO sornio_neon_enrollment_owner;

GRANT SELECT (id,email,"emailVerified",banned) ON neon_auth."user" TO sornio_neon_enrollment_owner;

GRANT SELECT ("userId","providerId",password) ON neon_auth.account TO sornio_neon_enrollment_owner;

GRANT SELECT (legacy_user_id,neon_user_id,re_enrollment_state), UPDATE (re_enrollment_state) ON sornio_migration_private.identity_map TO sornio_neon_enrollment_owner;

GRANT SELECT (id,re_enrollment_state), UPDATE (re_enrollment_state) ON sornio_identity.principals TO sornio_neon_enrollment_owner;

GRANT SELECT (source_table,payload) ON sornio_migration_private.source_snapshot TO sornio_neon_enrollment_owner;

CREATE POLICY r31_enrollment_snapshot_read ON sornio_migration_private.source_snapshot FOR SELECT TO sornio_neon_enrollment_owner USING(source_table='auth.users.identity_metadata');

CREATE POLICY r31_enrollment_map_read ON sornio_migration_private.identity_map FOR SELECT TO sornio_neon_enrollment_owner USING(true);

CREATE POLICY r31_enrollment_map_transition ON sornio_migration_private.identity_map FOR UPDATE TO sornio_neon_enrollment_owner USING(re_enrollment_state='pending') WITH CHECK(re_enrollment_state='verified');

CREATE POLICY r31_enrollment_principal_read ON sornio_identity.principals FOR SELECT TO sornio_neon_enrollment_owner USING(true);

CREATE POLICY r31_enrollment_principal_transition ON sornio_identity.principals FOR UPDATE TO sornio_neon_enrollment_owner USING(re_enrollment_state='pending') WITH CHECK(re_enrollment_state='active');

CREATE TABLE sornio_migration_private.enrollment_audit (
 legacy_user_id uuid PRIMARY KEY REFERENCES sornio_identity.principals(id) ON DELETE RESTRICT,
 neon_user_id uuid NOT NULL UNIQUE,
 provider_session_id uuid NOT NULL,
 completed_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

ALTER TABLE sornio_migration_private.enrollment_audit ENABLE ROW LEVEL SECURITY;

ALTER TABLE sornio_migration_private.enrollment_audit FORCE ROW LEVEL SECURITY;

REVOKE ALL ON sornio_migration_private.enrollment_audit FROM PUBLIC;

CREATE POLICY r31_enrollment_audit_append ON sornio_migration_private.enrollment_audit FOR INSERT TO sornio_neon_enrollment_owner WITH CHECK(true);

GRANT INSERT (legacy_user_id,neon_user_id,provider_session_id) ON sornio_migration_private.enrollment_audit TO sornio_neon_enrollment_owner;

CREATE TRIGGER enrollment_audit_immutable BEFORE UPDATE OR DELETE ON sornio_migration_private.enrollment_audit FOR EACH ROW EXECUTE FUNCTION public.audit_logs_reject_mutation();

SET LOCAL ROLE sornio_neon_gateway_owner;

GRANT USAGE, CREATE ON SCHEMA sornio_api TO sornio_neon_enrollment_owner;

RESET ROLE;

SET LOCAL ROLE sornio_neon_enrollment_owner;

CREATE FUNCTION sornio_api.complete_re_enrollment(p_token text,p_neon_user_id uuid)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE old_id uuid; provider_sid uuid; map_state text; principal_state text; affected integer;
BEGIN
  SELECT m.legacy_user_id,s.id,m.re_enrollment_state,p.re_enrollment_state
    INTO old_id,provider_sid,map_state,principal_state
  FROM neon_auth.session s
  JOIN neon_auth."user" u ON u.id=s."userId"
  JOIN sornio_migration_private.identity_map m ON m.neon_user_id=u.id
  JOIN sornio_identity.principals p ON p.id=m.legacy_user_id
  WHERE length(p_token) BETWEEN 20 AND 512 AND s.token=p_token AND u.id=p_neon_user_id
    AND s."expiresAt">statement_timestamp() AND s."impersonatedBy" IS NULL
    AND u.banned IS NOT TRUE AND u."emailVerified"
    AND EXISTS(SELECT 1 FROM neon_auth.account a WHERE a."userId"=u.id
      AND a."providerId"='credential' AND a.password IS NOT NULL AND length(a.password)>0)
    AND EXISTS(
      SELECT 1 FROM sornio_migration_private.source_snapshot snap
      CROSS JOIN LATERAL jsonb_to_recordset(snap.payload::jsonb) AS src(id uuid,email text)
      WHERE snap.source_table='auth.users.identity_metadata' AND src.id=m.legacy_user_id
        AND length(btrim(src.email))>0 AND lower(btrim(src.email))=lower(btrim(u.email)))
    AND (m.re_enrollment_state='pending' AND p.re_enrollment_state='pending')
  FOR UPDATE OF m,p;
  -- FOR UPDATE policies only permit pending rows. An already activated account
  -- has access via session_context; a retry must prove an active mapped session
  -- independently below. No reactivation of inconsistent state.
  IF NOT FOUND THEN
    IF EXISTS(
      SELECT 1 FROM neon_auth.session s JOIN neon_auth."user" u ON u.id=s."userId"
      JOIN sornio_migration_private.identity_map m ON m.neon_user_id=u.id
      JOIN sornio_identity.principals p ON p.id=m.legacy_user_id
      WHERE length(p_token) BETWEEN 20 AND 512 AND s.token=p_token AND u.id=p_neon_user_id
        AND s."expiresAt">statement_timestamp() AND s."impersonatedBy" IS NULL
        AND u.banned IS NOT TRUE AND u."emailVerified"
        AND m.re_enrollment_state='verified' AND p.re_enrollment_state='active'
        AND EXISTS(SELECT 1 FROM neon_auth.account a WHERE a."userId"=u.id AND a."providerId"='credential' AND a.password IS NOT NULL AND length(a.password)>0)
        AND EXISTS(SELECT 1 FROM sornio_migration_private.source_snapshot snap
          CROSS JOIN LATERAL jsonb_to_recordset(snap.payload::jsonb) AS src(id uuid,email text)
          WHERE snap.source_table='auth.users.identity_metadata' AND src.id=m.legacy_user_id
            AND length(btrim(src.email))>0 AND lower(btrim(src.email))=lower(btrim(u.email))))
    THEN RETURN 'active'; END IF;
    RETURN 'denied';
  END IF;
  -- Both rows are locked, exact single-row transition with a mandatory audit.
  UPDATE sornio_migration_private.identity_map SET re_enrollment_state='verified'
    WHERE legacy_user_id=old_id AND neon_user_id=p_neon_user_id AND re_enrollment_state='pending';
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'enrollment state transition refused' USING ERRCODE='42501'; END IF;
  UPDATE sornio_identity.principals SET re_enrollment_state='active'
    WHERE id=old_id AND re_enrollment_state='pending';
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'principal state transition refused' USING ERRCODE='42501'; END IF;
  INSERT INTO sornio_migration_private.enrollment_audit(legacy_user_id,neon_user_id,provider_session_id)
    VALUES(old_id,p_neon_user_id,provider_sid);
  RETURN 'active';
END
$$;

REVOKE ALL ON FUNCTION sornio_api.complete_re_enrollment(text,uuid) FROM PUBLIC;

RESET ROLE;

SET LOCAL ROLE sornio_neon_gateway_owner;

REVOKE CREATE ON SCHEMA sornio_api FROM sornio_neon_enrollment_owner;

RESET ROLE;
COMMIT;
