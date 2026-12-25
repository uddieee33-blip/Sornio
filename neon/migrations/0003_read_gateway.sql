-- R31.1: locked Neon Auth session and read-only authorization gateway.
-- Apply ONLY to the dedicated staged branch after migrations 0001 and 0002.
-- This does not enable the Data API, mint a login credential, set passwords,
-- activate users, expose a browser-facing handler or enable mutation/replication.
-- Create distinct NOLOGIN/NOBYPASSRLS roles; never reuse sornio_owner.
-- The definer owner can read only specified columns through internal RLS
-- policies. The server role has EXECUTE on the narrow read/status entry points
-- and is not a member of the definer or administrator roles.
-- Use bound provider-session token + provider subject from verified server SDK.
-- Never authorize from a caller-provided UUID/role, decoded claims or a GUC.
-- Password readiness checks only whether a credential exists; no hash is returned.
-- Production activation / write operations require a separate qualified flow.
BEGIN;
CREATE ROLE sornio_neon_gateway_owner NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;

CREATE ROLE sornio_neon_server NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;

GRANT sornio_neon_gateway_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;

GRANT sornio_neon_server TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;

CREATE SCHEMA sornio_api AUTHORIZATION sornio_neon_gateway_owner;

GRANT USAGE ON SCHEMA neon_auth,sornio_migration_private,sornio_identity,public TO sornio_neon_gateway_owner;

GRANT SELECT (id,"userId",token,"expiresAt","impersonatedBy") ON neon_auth.session TO sornio_neon_gateway_owner;

GRANT SELECT (id,"emailVerified",banned) ON neon_auth."user" TO sornio_neon_gateway_owner;

GRANT SELECT ("userId","providerId",password) ON neon_auth.account TO sornio_neon_gateway_owner;

GRANT SELECT (legacy_user_id,neon_user_id,re_enrollment_state) ON sornio_migration_private.identity_map TO sornio_neon_gateway_owner;

GRANT SELECT (id,re_enrollment_state) ON sornio_identity.principals TO sornio_neon_gateway_owner;

GRANT SELECT (business_id,user_id,role) ON public.business_members TO sornio_neon_gateway_owner;

GRANT SELECT (id,status,sync_generation) ON public.businesses TO sornio_neon_gateway_owner;

GRANT SELECT (id,business_id,user_id,owner_name,owner_phone,owner_email,gstin,business_name,description,template_id,currency,timezone,upi_id,bank,setup_complete,created_at,updated_at) ON public.owner_profiles TO sornio_neon_gateway_owner;

GRANT SELECT (business_id,record) ON public.business_plan_records TO sornio_neon_gateway_owner;

GRANT SELECT (business_id,kind,record_id,data,revision) ON public.operating_records TO sornio_neon_gateway_owner;

CREATE POLICY r31_gateway_read ON sornio_migration_private.identity_map FOR SELECT TO sornio_neon_gateway_owner USING (true);

CREATE POLICY r31_gateway_read ON sornio_identity.principals FOR SELECT TO sornio_neon_gateway_owner USING (true);

CREATE POLICY r31_gateway_read ON public.business_members FOR SELECT TO sornio_neon_gateway_owner USING (true);

CREATE POLICY r31_gateway_read ON public.businesses FOR SELECT TO sornio_neon_gateway_owner USING (true);

CREATE POLICY r31_gateway_read ON public.owner_profiles FOR SELECT TO sornio_neon_gateway_owner USING (true);

CREATE POLICY r31_gateway_read ON public.business_plan_records FOR SELECT TO sornio_neon_gateway_owner USING (true);

CREATE POLICY r31_gateway_read ON public.operating_records FOR SELECT TO sornio_neon_gateway_owner USING (true);

SET LOCAL ROLE sornio_neon_gateway_owner;

REVOKE ALL ON SCHEMA sornio_api FROM PUBLIC;

GRANT USAGE ON SCHEMA sornio_api TO sornio_neon_server;

CREATE FUNCTION sornio_api._session_subject(p_token text,p_neon_user_id uuid)
RETURNS TABLE (principal_id uuid, provider_session_id uuid, expires_at timestamptz, email_verified boolean, has_password boolean, mapping_state text, principal_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT m.legacy_user_id,s.id,s."expiresAt",u."emailVerified",
        EXISTS(SELECT 1 FROM neon_auth.account a WHERE a."userId"=u.id AND a."providerId"='credential' AND a.password IS NOT NULL AND length(a.password)>0),
        m.re_enrollment_state,p.re_enrollment_state
 FROM neon_auth.session s
 JOIN neon_auth."user" u ON u.id=s."userId"
 JOIN sornio_migration_private.identity_map m ON m.neon_user_id=u.id
 JOIN sornio_identity.principals p ON p.id=m.legacy_user_id
 WHERE length(p_token) BETWEEN 20 AND 512 AND s.token=p_token AND u.id=p_neon_user_id
   AND s."expiresAt">statement_timestamp() AND s."impersonatedBy" IS NULL AND u.banned IS NOT TRUE
$$;

CREATE FUNCTION sornio_api._scope(p_token text,p_neon_user_id uuid,p_business_id uuid)
RETURNS TABLE(principal_id uuid, member_role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT s.principal_id,m.role FROM sornio_api._session_subject(p_token,p_neon_user_id) s
 JOIN public.business_members m ON m.user_id=s.principal_id
 JOIN public.businesses b ON b.id=m.business_id
 WHERE b.id=p_business_id AND b.status='active' AND s.email_verified AND s.has_password
   AND s.mapping_state='verified' AND s.principal_state='active'
$$;

CREATE FUNCTION sornio_api.enrollment_status(p_token text,p_neon_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT COALESCE((SELECT CASE
   WHEN NOT email_verified THEN 'verification_required'
   WHEN NOT has_password THEN 'password_required'
   WHEN mapping_state='verified' AND principal_state='active' THEN 'active'
   WHEN mapping_state='pending' AND principal_state='pending' THEN 'ready_for_review'
   ELSE 'denied' END
 FROM sornio_api._session_subject(p_token,p_neon_user_id)), 'denied')
$$;

CREATE FUNCTION sornio_api.session_context(p_token text,p_neon_user_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT jsonb_build_object(
   'userId',s.principal_id,'sessionId',s.provider_session_id,
   'expiresAt',floor(extract(epoch from s.expires_at)),
   'memberships',(SELECT COALESCE(jsonb_agg(jsonb_build_object('businessId',m.business_id,'role',m.role) ORDER BY m.business_id),'[]'::jsonb) FROM public.business_members m JOIN public.businesses b ON b.id=m.business_id WHERE m.user_id=s.principal_id AND b.status='active'))
 FROM sornio_api._session_subject(p_token,p_neon_user_id) s
 WHERE s.email_verified AND s.has_password AND s.mapping_state='verified' AND s.principal_state='active'
 AND EXISTS(SELECT 1 FROM public.business_members m JOIN public.businesses b ON b.id=m.business_id WHERE m.user_id=s.principal_id AND b.status='active')
$$;

CREATE FUNCTION sornio_api.read_business_plan(p_token text,p_neon_user_id uuid,p_business_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT jsonb_build_object('businessId',p_business_id,'record',(SELECT record FROM public.business_plan_records WHERE business_id=p_business_id))
 WHERE EXISTS(SELECT 1 FROM sornio_api._scope(p_token,p_neon_user_id,p_business_id))
$$;

CREATE FUNCTION sornio_api.read_owner_profile(p_token text,p_neon_user_id uuid,p_business_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT jsonb_build_object('businessId',p_business_id,'profile',(
  SELECT jsonb_build_object('id',id,'business_id',business_id,'user_id',user_id,'owner_name',owner_name,'owner_phone',owner_phone,
  'owner_email',owner_email,'gstin',gstin,'business_name',business_name,'description',description,'template_id',template_id,
  'currency',currency,'timezone',timezone,'upi_id',upi_id,'bank',bank,'setup_complete',setup_complete,'created_at',created_at,'updated_at',updated_at)
  FROM public.owner_profiles WHERE business_id=p_business_id))
 WHERE EXISTS(SELECT 1 FROM sornio_api._scope(p_token,p_neon_user_id,p_business_id) WHERE member_role IN ('owner','manager'))
$$;

CREATE FUNCTION sornio_api.read_operating_snapshot(p_token text,p_neon_user_id uuid,p_business_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT jsonb_build_object('businessId',b.id,'generation',b.sync_generation,'records',
   COALESCE((SELECT jsonb_agg(jsonb_build_object('kind',r.kind,'id',r.record_id,'data',r.data,'revision',r.revision) ORDER BY r.kind,r.record_id) FROM public.operating_records r WHERE r.business_id=b.id),'[]'::jsonb))
 FROM public.businesses b
 WHERE b.id=p_business_id AND EXISTS(SELECT 1 FROM sornio_api._scope(p_token,p_neon_user_id,p_business_id) WHERE member_role IN ('owner','manager'))
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sornio_api FROM PUBLIC;

GRANT EXECUTE ON FUNCTION sornio_api.enrollment_status(text,uuid) TO sornio_neon_server;

GRANT EXECUTE ON FUNCTION sornio_api.session_context(text,uuid) TO sornio_neon_server;

GRANT EXECUTE ON FUNCTION sornio_api.read_business_plan(text,uuid,uuid) TO sornio_neon_server;

GRANT EXECUTE ON FUNCTION sornio_api.read_owner_profile(text,uuid,uuid) TO sornio_neon_server;

GRANT EXECUTE ON FUNCTION sornio_api.read_operating_snapshot(text,uuid,uuid) TO sornio_neon_server;

RESET ROLE;
COMMIT;
