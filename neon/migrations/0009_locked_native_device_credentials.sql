-- R31.9: staged publisher admission, rotation and revocation.
-- No runtime grants, login, tenant links, credentials, or events are created.
-- Apply only after independent review on the isolated migration branch.
BEGIN;
CREATE ROLE sornio_neon_device_owner NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT sornio_neon_device_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;

-- Trusted migration administrator links verified native workspace identity to
-- exactly one hosted tenant. No application function can create or edit links.
CREATE TABLE native_replication.tenant_links (
  hosted_business_id uuid PRIMARY KEY REFERENCES public.businesses(id),
  native_business_id text UNIQUE NOT NULL REFERENCES native_replication.businesses(business_id)
);
CREATE TABLE native_replication.publisher_credentials (
  device_id text PRIMARY KEY REFERENCES native_replication.devices(device_id),
  credential_digest text UNIQUE NOT NULL CHECK (credential_digest ~ '^[a-f0-9]{64}$'),
  restore_generation text NOT NULL CHECK (restore_generation ~ '^[A-Za-z0-9_-]{1,128}$'),
  revision integer NOT NULL CHECK (revision > 0),
  issued_by uuid NOT NULL REFERENCES sornio_identity.principals(id),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > issued_at)
);
ALTER TABLE native_replication.tenant_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.tenant_links FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.publisher_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.publisher_credentials FORCE ROW LEVEL SECURITY;
REVOKE ALL ON native_replication.tenant_links, native_replication.publisher_credentials FROM PUBLIC;

GRANT USAGE ON SCHEMA native_replication, public, sornio_identity, sornio_migration_private, neon_auth TO sornio_neon_device_owner;
GRANT SELECT ON native_replication.tenant_links, native_replication.publisher_credentials TO sornio_neon_device_owner;
GRANT INSERT, UPDATE (credential_digest, revision, issued_by, issued_at, expires_at) ON native_replication.publisher_credentials TO sornio_neon_device_owner;
GRANT SELECT (business_id,business_name,portal_id), UPDATE (business_name) ON native_replication.businesses TO sornio_neon_device_owner;
GRANT SELECT (device_id,business_id,role,restore_generation,revoked), INSERT (device_id,business_id,role,restore_generation), UPDATE (revoked) ON native_replication.devices TO sornio_neon_device_owner;
GRANT SELECT (business_id,restore_generation) ON native_replication.projection_cursor TO sornio_neon_device_owner;
GRANT SELECT (id,owner_id,status), UPDATE (updated_at) ON public.businesses TO sornio_neon_device_owner;
GRANT SELECT (business_id,user_id,role) ON public.business_members TO sornio_neon_device_owner;
GRANT SELECT (id,re_enrollment_state) ON sornio_identity.principals TO sornio_neon_device_owner;
GRANT SELECT (legacy_user_id,neon_user_id,re_enrollment_state) ON sornio_migration_private.identity_map TO sornio_neon_device_owner;
GRANT SELECT (id,"emailVerified",banned) ON neon_auth."user" TO sornio_neon_device_owner;
GRANT INSERT (business_id,actor_user_id,entity_type,entity_id,action,details,source) ON public.audit_logs TO sornio_neon_device_owner;

CREATE POLICY r319_links_read ON native_replication.tenant_links FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_credentials_read ON native_replication.publisher_credentials FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_credentials_insert ON native_replication.publisher_credentials FOR INSERT TO sornio_neon_device_owner WITH CHECK(true);
CREATE POLICY r319_credentials_rotate ON native_replication.publisher_credentials FOR UPDATE TO sornio_neon_device_owner USING(true) WITH CHECK(true);
CREATE POLICY r319_business_read ON native_replication.businesses FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_business_lock ON native_replication.businesses FOR UPDATE TO sornio_neon_device_owner USING(true) WITH CHECK(true);
CREATE POLICY r319_devices_read ON native_replication.devices FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_devices_insert ON native_replication.devices FOR INSERT TO sornio_neon_device_owner WITH CHECK(role='publisher' AND NOT revoked);
CREATE POLICY r319_devices_revoke ON native_replication.devices FOR UPDATE TO sornio_neon_device_owner USING(role='publisher') WITH CHECK(role='publisher' AND revoked);
CREATE POLICY r319_projection_read ON native_replication.projection_cursor FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_hosted_read ON public.businesses FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_hosted_lock ON public.businesses FOR UPDATE TO sornio_neon_device_owner USING(true) WITH CHECK(true);
CREATE POLICY r319_member_read ON public.business_members FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_principal_read ON sornio_identity.principals FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_identity_read ON sornio_migration_private.identity_map FOR SELECT TO sornio_neon_device_owner USING(true);
CREATE POLICY r319_device_audit ON public.audit_logs FOR INSERT TO sornio_neon_device_owner WITH CHECK(entity_type='native_publisher');

SET LOCAL ROLE sornio_neon_gateway_owner;
GRANT USAGE, CREATE ON SCHEMA sornio_api TO sornio_neon_device_owner;
GRANT EXECUTE ON FUNCTION sornio_api._bound_scope(text,uuid,uuid,uuid,uuid,text) TO sornio_neon_device_owner;
RESET ROLE;

SET LOCAL ROLE sornio_neon_device_owner;
CREATE FUNCTION sornio_api._lock_native_owner(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_step_up boolean)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE native_id text;
BEGIN
  IF NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,'owner') THEN
    RAISE EXCEPTION 'device authorization denied' USING ERRCODE='42501'; END IF;
  IF p_step_up IS DISTINCT FROM true THEN RAISE EXCEPTION 'password proof required' USING ERRCODE='P0428'; END IF;
  -- Same hosted business lock as existing team/financial mutation functions.
  PERFORM 1 FROM public.businesses WHERE id=p_business AND owner_id=p_principal AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'device authorization denied' USING ERRCODE='42501'; END IF;
  SELECT native_business_id INTO native_id FROM native_replication.tenant_links WHERE hosted_business_id=p_business;
  IF native_id IS NULL THEN RAISE EXCEPTION 'workspace not linked' USING ERRCODE='42501'; END IF;
  -- Same native business lock as durable ingestion. Rotation/revocation cannot
  -- race with a transaction which has already checked the credential.
  PERFORM 1 FROM native_replication.businesses WHERE business_id=native_id FOR UPDATE;
  IF NOT FOUND OR NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,'owner') THEN
    RAISE EXCEPTION 'device authorization denied' USING ERRCODE='42501'; END IF;
  RETURN native_id;
END $$;

CREATE FUNCTION sornio_api.issue_native_publisher(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_device text,p_generation text,p_digest text,p_expected_revision integer,p_step_up boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE native_id text; device_row record; old_revision integer; next_revision integer; issued timestamptz; expires timestamptz;
BEGIN
  native_id := sornio_api._lock_native_owner(p_token,p_neon_user,p_business,p_session,p_principal,p_step_up);
  IF p_device IS NULL OR p_device !~ '^[A-Za-z0-9_-]{8,80}$' OR p_generation IS NULL OR p_generation !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_expected_revision IS NULL OR p_expected_revision < 0 OR p_expected_revision >= 2147483647 THEN
    RAISE EXCEPTION 'invalid device request' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM native_replication.projection_cursor WHERE business_id=native_id AND restore_generation<>p_generation) THEN
    RAISE EXCEPTION 'restore reconciliation required' USING ERRCODE='40001'; END IF;
  SELECT device_id,business_id,role,restore_generation,revoked INTO device_row FROM native_replication.devices WHERE device_id=p_device FOR UPDATE;
  IF FOUND THEN
    IF device_row.business_id<>native_id OR device_row.role<>'publisher' OR device_row.revoked OR device_row.restore_generation<>p_generation THEN
      RAISE EXCEPTION 'device authorization denied' USING ERRCODE='42501'; END IF;
    SELECT revision INTO old_revision FROM native_replication.publisher_credentials WHERE device_id=p_device AND restore_generation=p_generation;
    IF old_revision IS NULL OR old_revision<>p_expected_revision THEN
      RAISE EXCEPTION 'device credential revision changed' USING ERRCODE='40001'; END IF;
  ELSE
    IF p_expected_revision<>0 THEN RAISE EXCEPTION 'device credential revision changed' USING ERRCODE='40001'; END IF;
    INSERT INTO native_replication.devices(device_id,business_id,role,restore_generation) VALUES(p_device,native_id,'publisher',p_generation);
  END IF;
  next_revision := p_expected_revision+1;
  issued := clock_timestamp();
  expires := issued+interval '7 days';
  IF p_expected_revision=0 THEN
    INSERT INTO native_replication.publisher_credentials(device_id,credential_digest,restore_generation,revision,issued_by,issued_at,expires_at)
    VALUES(p_device,p_digest,p_generation,next_revision,p_principal,issued,expires);
  ELSE
    UPDATE native_replication.publisher_credentials SET credential_digest=p_digest,revision=next_revision,issued_by=p_principal,issued_at=issued,expires_at=expires
    WHERE device_id=p_device AND revision=p_expected_revision AND credential_digest<>p_digest;
    IF NOT FOUND THEN RAISE EXCEPTION 'device credential revision changed' USING ERRCODE='40001'; END IF;
  END IF;
  INSERT INTO public.audit_logs(business_id,actor_user_id,entity_type,entity_id,action,details,source)
  VALUES(p_business,p_principal,'native_publisher',p_business,CASE WHEN p_expected_revision=0 THEN 'native.publisher_enrolled' ELSE 'native.publisher_rotated' END,
    jsonb_build_object('deviceId',p_device,'revision',next_revision),'database');
  RETURN jsonb_build_object('businessId',p_business,'nativeBusinessId',native_id,'deviceId',p_device,'restoreGeneration',p_generation,
    'revision',next_revision,'expiresAtMs',floor(extract(epoch FROM expires)*1000));
END $$;

CREATE FUNCTION sornio_api.revoke_native_publisher(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_device text,p_step_up boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE native_id text; device_row record; changed boolean;
BEGIN
  native_id := sornio_api._lock_native_owner(p_token,p_neon_user,p_business,p_session,p_principal,p_step_up);
  SELECT device_id,business_id,role,revoked INTO device_row FROM native_replication.devices WHERE device_id=p_device FOR UPDATE;
  IF NOT FOUND OR device_row.business_id<>native_id OR device_row.role<>'publisher' THEN
    RAISE EXCEPTION 'device authorization denied' USING ERRCODE='42501'; END IF;
  changed := NOT device_row.revoked;
  IF changed THEN
    UPDATE native_replication.devices SET revoked=true WHERE device_id=p_device;
    INSERT INTO public.audit_logs(business_id,actor_user_id,entity_type,entity_id,action,details,source)
    VALUES(p_business,p_principal,'native_publisher',p_business,'native.publisher_revoked',jsonb_build_object('deviceId',p_device),'database');
  END IF;
  RETURN jsonb_build_object('businessId',p_business,'deviceId',p_device,'changed',changed);
END $$;

-- Must execute within the same transaction as durable ingest. Acquire the
-- hosted then native row lock in enrollment/revocation order, and revalidate
-- the credential after any wait. Never authorize from the initial lookup.
CREATE FUNCTION sornio_api.resolve_native_publisher(p_digest text,p_native_business text,p_device text,p_generation text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE hosted_id uuid; result jsonb;
BEGIN
  SELECT l.hosted_business_id INTO hosted_id FROM native_replication.tenant_links l
    JOIN native_replication.devices d ON d.business_id=l.native_business_id
    JOIN native_replication.publisher_credentials c ON c.device_id=d.device_id
    WHERE c.credential_digest=p_digest AND d.business_id=p_native_business AND d.device_id=p_device
      AND d.restore_generation=p_generation AND c.restore_generation=p_generation AND NOT d.revoked;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.businesses WHERE id=hosted_id AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM 1 FROM native_replication.businesses WHERE business_id=p_native_business FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('businessId',d.business_id,'businessName',n.business_name,'portalId',n.portal_id,
    'deviceId',d.device_id,'displayName','Desktop publisher','role','publisher','restoreGeneration',d.restore_generation,
    'expiresAtMs',floor(extract(epoch FROM c.expires_at)*1000),'revoked',false) INTO result
  FROM native_replication.publisher_credentials c
  JOIN native_replication.devices d ON d.device_id=c.device_id
  JOIN native_replication.businesses n ON n.business_id=d.business_id
  JOIN native_replication.tenant_links l ON l.native_business_id=d.business_id
  JOIN public.businesses b ON b.id=l.hosted_business_id AND b.owner_id=c.issued_by AND b.status='active'
  JOIN public.business_members m ON m.business_id=b.id AND m.user_id=c.issued_by AND m.role='owner'
  JOIN sornio_identity.principals p ON p.id=c.issued_by AND p.re_enrollment_state='active'
  JOIN sornio_migration_private.identity_map i ON i.legacy_user_id=p.id AND i.re_enrollment_state='verified'
  JOIN neon_auth."user" u ON u.id=i.neon_user_id AND u."emailVerified" AND u.banned IS NOT TRUE
  WHERE l.hosted_business_id=hosted_id AND c.credential_digest=p_digest AND d.business_id=p_native_business AND d.device_id=p_device
    AND d.role='publisher' AND NOT d.revoked AND d.restore_generation=p_generation
    AND c.restore_generation=p_generation AND c.expires_at>clock_timestamp()
    AND NOT EXISTS(SELECT 1 FROM native_replication.projection_cursor x WHERE x.business_id=d.business_id AND x.restore_generation<>p_generation);
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION sornio_api._lock_native_owner(text,uuid,uuid,uuid,uuid,boolean),
  sornio_api.issue_native_publisher(text,uuid,uuid,uuid,uuid,text,text,text,integer,boolean),
  sornio_api.revoke_native_publisher(text,uuid,uuid,uuid,uuid,text,boolean),
  sornio_api.resolve_native_publisher(text,text,text,text) FROM PUBLIC;
RESET ROLE;
SET LOCAL ROLE sornio_neon_gateway_owner;
REVOKE CREATE ON SCHEMA sornio_api FROM sornio_neon_device_owner;
RESET ROLE;
-- No EXECUTE granted to the hosted server, no publish role and no transport.
COMMIT;
