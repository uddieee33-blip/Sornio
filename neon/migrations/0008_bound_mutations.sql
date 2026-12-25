-- R31.7: bind staged writes to the exact live provider session, principal,
-- business and role at the DB write boundary, after the business-row lock.
-- Isolated migration branch only; no app grants, LOGIN or account changes.
BEGIN;
SET LOCAL ROLE sornio_neon_gateway_owner;
GRANT CREATE ON SCHEMA sornio_api TO sornio_neon_mutation_owner, sornio_neon_enrollment_owner;
GRANT EXECUTE ON FUNCTION sornio_api._bound_scope(text,uuid,uuid,uuid,uuid,text) TO sornio_neon_mutation_owner;
RESET ROLE;
SET LOCAL ROLE sornio_neon_mutation_owner;

CREATE FUNCTION sornio_api._require_bound_mutation(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_role text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_role IS NULL OR p_role NOT IN ('owner','manager') OR NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role) THEN
  RAISE EXCEPTION 'bound mutation denied' USING ERRCODE='42501'; END IF;
 -- All staged membership changes and operational writes serialize on this row.
 PERFORM 1 FROM public.businesses WHERE id=p_business AND status='active' FOR UPDATE;
 IF NOT FOUND OR NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role) THEN
  RAISE EXCEPTION 'bound mutation denied' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION sornio_api.write_owner_profile_bound(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_role text,p_profile jsonb,p_step_up boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 PERFORM sornio_api._require_bound_mutation(p_token,p_neon_user,p_business,p_session,p_principal,p_role);
 result := sornio_api.write_owner_profile(p_token,p_neon_user,p_business,p_profile,p_step_up);
 IF result IS NULL OR NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role) THEN
  RAISE EXCEPTION 'bound mutation denied' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;

CREATE FUNCTION sornio_api.sync_operating_records_bound(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_role text,p_generation bigint,p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 PERFORM sornio_api._require_bound_mutation(p_token,p_neon_user,p_business,p_session,p_principal,p_role);
 result := sornio_api.sync_operating_records(p_token,p_neon_user,p_business,p_generation,p_changes);
 IF result IS NULL OR NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role) THEN
  RAISE EXCEPTION 'bound mutation denied' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;

CREATE FUNCTION sornio_api.change_business_plan_bound(p_token text,p_neon_user uuid,p_business uuid,p_session uuid,p_principal uuid,p_role text,p_action text,p_code_hash text,p_step_up boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 PERFORM sornio_api._require_bound_mutation(p_token,p_neon_user,p_business,p_session,p_principal,p_role);
 result := sornio_api.change_business_plan(p_token,p_neon_user,p_business,p_action,p_code_hash,p_step_up);
 IF result IS NULL OR NOT sornio_api._bound_scope(p_token,p_neon_user,p_business,p_session,p_principal,p_role) THEN
  RAISE EXCEPTION 'bound mutation denied' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION sornio_api._require_bound_mutation(text,uuid,uuid,uuid,uuid,text),
 sornio_api.write_owner_profile_bound(text,uuid,uuid,uuid,uuid,text,jsonb,boolean),
 sornio_api.sync_operating_records_bound(text,uuid,uuid,uuid,uuid,text,bigint,jsonb),
 sornio_api.change_business_plan_bound(text,uuid,uuid,uuid,uuid,text,text,text,boolean) FROM PUBLIC;
RESET ROLE;

SET LOCAL ROLE sornio_neon_enrollment_owner;
CREATE FUNCTION sornio_api.complete_re_enrollment_bound(p_token text,p_neon_user uuid,p_session uuid)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM neon_auth.session s WHERE s.id=p_session AND s."userId"=p_neon_user
   AND s.token=p_token AND s."expiresAt">statement_timestamp() AND s."impersonatedBy" IS NULL) THEN
  RETURN 'denied'; END IF;
 RETURN sornio_api.complete_re_enrollment(p_token,p_neon_user);
END $$;
REVOKE ALL ON FUNCTION sornio_api.complete_re_enrollment_bound(text,uuid,uuid) FROM PUBLIC;
RESET ROLE;

SET LOCAL ROLE sornio_neon_gateway_owner;
REVOKE CREATE ON SCHEMA sornio_api FROM sornio_neon_mutation_owner,sornio_neon_enrollment_owner;
RESET ROLE;
-- Both original internal functions and bound entry points remain inaccessible
-- to the runtime/server roles until their own explicit qualification gates.
COMMIT;
