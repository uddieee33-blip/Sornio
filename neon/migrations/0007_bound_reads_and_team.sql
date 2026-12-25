-- R31.6: exact-session reads, a locked runtime role and staged existing-team management.
-- Isolated migration branch ONLY. No password, LOGIN, enrollment, team or mutation
-- grants to application role are enabled. No existing account or business data changes.
BEGIN;
CREATE ROLE sornio_neon_runtime NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT sornio_neon_server TO sornio_neon_runtime WITH INHERIT FALSE, SET TRUE, ADMIN FALSE;

SET LOCAL ROLE sornio_neon_gateway_owner;
CREATE FUNCTION sornio_api._bound_scope(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_role text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM sornio_api._session_subject(p_token,p_neon_user) s
 JOIN sornio_api._scope(p_token,p_neon_user,p_business) m ON s.principal_id=m.principal_id
 WHERE s.provider_session_id=p_session AND s.principal_id=p_principal
 AND CASE m.member_role WHEN 'staff' THEN 'cashier' WHEN 'accountant' THEN 'auditor'
 WHEN 'viewer' THEN 'auditor' ELSE m.member_role END=p_role)
$$;
CREATE FUNCTION sornio_api.read_bound(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_role text,p_kind text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE p_kind WHEN 'plan' THEN sornio_api.read_business_plan(p_token,p_neon_user,p_business)
 WHEN 'profile' THEN sornio_api.read_owner_profile(p_token,p_neon_user,p_business)
 WHEN 'snapshot' THEN sornio_api.read_operating_snapshot(p_token,p_neon_user,p_business)
 ELSE NULL END
 WHERE sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role)
$$;
REVOKE ALL ON FUNCTION sornio_api._bound_scope(text,uuid,uuid,uuid,uuid,text), sornio_api.read_bound(text,uuid,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sornio_api.read_bound(text,uuid,uuid,uuid,uuid,text,text) TO sornio_neon_server;
RESET ROLE;

CREATE ROLE sornio_neon_team_owner NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT sornio_neon_team_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE ON SCHEMA public, sornio_migration_private, neon_auth TO sornio_neon_team_owner;
GRANT SELECT (id,owner_id,name,status), UPDATE (updated_at) ON public.businesses TO sornio_neon_team_owner;
GRANT SELECT (business_id,user_id,role,created_at), UPDATE (role,updated_at), DELETE ON public.business_members TO sornio_neon_team_owner;
GRANT SELECT (legacy_user_id,neon_user_id) ON sornio_migration_private.identity_map TO sornio_neon_team_owner;
GRANT SELECT (id,email) ON neon_auth."user" TO sornio_neon_team_owner;
GRANT INSERT (business_id,actor_user_id,entity_type,entity_id,action,details,source) ON public.audit_logs TO sornio_neon_team_owner;
CREATE POLICY r316_team_read ON public.businesses FOR SELECT TO sornio_neon_team_owner USING(true);
CREATE POLICY r316_team_lock ON public.businesses FOR UPDATE TO sornio_neon_team_owner USING(true) WITH CHECK(true);
CREATE POLICY r316_team_read ON public.business_members FOR SELECT TO sornio_neon_team_owner USING(true);
CREATE POLICY r316_team_update ON public.business_members FOR UPDATE TO sornio_neon_team_owner USING(role<>'owner') WITH CHECK(role<>'owner');
CREATE POLICY r316_team_remove ON public.business_members FOR DELETE TO sornio_neon_team_owner USING(role<>'owner');
CREATE POLICY r316_team_map ON sornio_migration_private.identity_map FOR SELECT TO sornio_neon_team_owner USING(true);
CREATE POLICY r316_team_audit ON public.audit_logs FOR INSERT TO sornio_neon_team_owner WITH CHECK(true);
SET LOCAL ROLE sornio_neon_gateway_owner;
GRANT USAGE, CREATE ON SCHEMA sornio_api TO sornio_neon_team_owner;
GRANT EXECUTE ON FUNCTION sornio_api._bound_scope(text,uuid,uuid,uuid,uuid,text) TO sornio_neon_team_owner;
RESET ROLE;
SET LOCAL ROLE sornio_neon_team_owner;
CREATE FUNCTION sornio_api.read_team(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_role text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('businessId',b.id,'name',b.name,'members',
 COALESCE((SELECT jsonb_agg(jsonb_build_object('userId',m.user_id,'role',m.role,'email',u.email,'addedAt',m.created_at) ORDER BY m.created_at,m.user_id)
 FROM public.business_members m LEFT JOIN sornio_migration_private.identity_map i ON i.legacy_user_id=m.user_id
 LEFT JOIN neon_auth."user" u ON u.id=i.neon_user_id WHERE m.business_id=b.id),'[]'::jsonb))
 FROM public.businesses b WHERE b.id=p_business AND b.owner_id=p_principal AND b.status='active' AND p_role='owner'
 AND sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role)
$$;
CREATE FUNCTION sornio_api.change_team_member(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_role text,p_action text,p_target uuid,p_next_role text,p_step_up boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE owner_id_value uuid; old_role text; affected integer;
BEGIN
 IF p_role IS DISTINCT FROM 'owner' OR NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role) THEN
  RAISE EXCEPTION 'owner required' USING ERRCODE='42501'; END IF;
 IF p_step_up IS DISTINCT FROM true THEN RAISE EXCEPTION 'password proof required' USING ERRCODE='P0428'; END IF;
 IF p_target IS NULL OR p_target=p_principal THEN RAISE EXCEPTION 'owner protected' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('role','remove') OR
 (p_action='role' AND (p_next_role IS NULL OR p_next_role NOT IN ('manager','staff','viewer'))) OR
 (p_action='remove' AND p_next_role IS NOT NULL) THEN RAISE EXCEPTION 'invalid action' USING ERRCODE='22023'; END IF;
 SELECT owner_id INTO owner_id_value FROM public.businesses WHERE id=p_business AND status='active' FOR UPDATE;
 IF owner_id_value IS DISTINCT FROM p_principal OR NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role) THEN
  RAISE EXCEPTION 'owner required' USING ERRCODE='42501'; END IF;
 SELECT role INTO old_role FROM public.business_members WHERE business_id=p_business AND user_id=p_target;
 IF old_role IS NULL OR old_role='owner' OR p_target=owner_id_value THEN RAISE EXCEPTION 'seat unavailable' USING ERRCODE='42501'; END IF;
 IF p_action='role' AND old_role=p_next_role THEN RETURN jsonb_build_object('businessId',p_business,'changed',false); END IF;
 IF p_action='role' THEN
  UPDATE public.business_members SET role=p_next_role,updated_at=now()
  WHERE business_id=p_business AND user_id=p_target AND role=old_role AND role<>'owner';
 ELSE
  DELETE FROM public.business_members WHERE business_id=p_business AND user_id=p_target AND role=old_role AND role<>'owner';
 END IF;
 GET DIAGNOSTICS affected=ROW_COUNT;
 IF affected<>1 THEN RAISE EXCEPTION 'seat changed' USING ERRCODE='40001'; END IF;
 INSERT INTO public.audit_logs(business_id,actor_user_id,entity_type,entity_id,action,details,source)
 VALUES(p_business,p_principal,'team_member',p_target,CASE p_action WHEN 'role' THEN 'team.role_changed' ELSE 'team.removed' END,
 jsonb_build_object('previousRole',old_role,'newRole',p_next_role),'database');
 RETURN jsonb_build_object('businessId',p_business,'changed',true);
END $$;
REVOKE ALL ON FUNCTION sornio_api.read_team(text,uuid,uuid,uuid,uuid,text), sornio_api.change_team_member(text,uuid,uuid,uuid,uuid,text,text,uuid,text,boolean) FROM PUBLIC;
-- Intentionally no GRANT to sornio_neon_server on either team function.
RESET ROLE;
COMMIT;
