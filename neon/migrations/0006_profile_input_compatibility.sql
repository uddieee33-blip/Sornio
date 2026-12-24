-- R31.4 follow-up: preserve formatted phone numbers accepted by the existing
-- profile contract; validate collection and bank shapes in the database.
-- Apply after 0005. Existing function ACL (no server/PUBLIC execute) is retained.
BEGIN;
SET LOCAL ROLE sornio_neon_gateway_owner;
GRANT CREATE ON SCHEMA sornio_api TO sornio_neon_mutation_owner;
RESET ROLE;
SET LOCAL ROLE sornio_neon_mutation_owner;
CREATE OR REPLACE FUNCTION sornio_api.write_owner_profile(p_token text,p_neon_user_id uuid,p_business_id uuid,p_profile jsonb,p_step_up boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE actor uuid; role_name text; b uuid:=p_business_id; owner_id_value uuid; prior public.owner_profiles%ROWTYPE;
  v public.owner_profiles%ROWTYPE; previous jsonb; after_row jsonb; changed text[]; sensitive boolean;
BEGIN
  SELECT s.principal_id,s.member_role INTO actor,role_name FROM sornio_api._scope(p_token,p_neon_user_id,b) s;
  IF role_name IS NULL OR role_name NOT IN ('owner','manager') THEN RAISE EXCEPTION 'profile permission required' USING ERRCODE='42501'; END IF;
  SELECT owner_id INTO owner_id_value FROM public.businesses WHERE id=b FOR UPDATE;
  SELECT s.principal_id,s.member_role INTO actor,role_name FROM sornio_api._scope(p_token,p_neon_user_id,b) s;
  IF role_name IS NULL OR role_name NOT IN ('owner','manager') OR owner_id_value IS NULL THEN RAISE EXCEPTION 'profile permission required' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_profile) IS DISTINCT FROM 'object' OR octet_length(p_profile::text)>8192 OR
    EXISTS(SELECT 1 FROM jsonb_object_keys(p_profile) k WHERE k NOT IN ('owner_name','owner_phone','owner_email','gstin','business_name','description','template_id','currency','timezone','upi_id','bank','setup_complete','updated_at'))
    THEN RAISE EXCEPTION 'invalid profile' USING ERRCODE='22023'; END IF;
  v:=jsonb_populate_record(NULL::public.owner_profiles,p_profile);
  IF v.owner_name IS NULL OR length(v.owner_name)>120 OR v.owner_phone IS NULL OR length(v.owner_phone)>32 OR length(regexp_replace(v.owner_phone,'[^0-9]','','g'))<10
    OR v.owner_email IS NULL OR length(v.owner_email)>254 OR v.gstin IS NULL OR v.business_name IS NULL OR length(v.business_name)>120
    OR v.description IS NULL OR length(v.description)>600 OR v.template_id IS NULL OR length(v.template_id)>120
    OR v.currency IS NULL OR v.currency !~ '^[A-Z]{3}$' OR v.timezone IS NULL OR length(v.timezone)>120
    OR v.updated_at IS NULL OR v.updated_at<'2020-01-01'::timestamptz OR v.updated_at>'2100-01-01'::timestamptz
    OR (v.upi_id IS NOT NULL AND (length(v.upi_id)>60 OR v.upi_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,255}@[A-Za-z][A-Za-z0-9]{1,63}$'))
    OR (v.gstin <> '' AND v.gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$')
    OR jsonb_typeof(v.bank) IS DISTINCT FROM 'object'
    OR (v.bank ? 'upiId' AND (v.bank->>'upiId' IS DISTINCT FROM v.upi_id))
    OR (v.bank ? 'accountNumber' AND (v.bank->>'accountNumber' !~ '^[0-9]{6,20}$' OR COALESCE(v.bank->>'accountHolder','')='' OR COALESCE(v.bank->>'ifsc','') !~ '^[A-Z]{4}0[A-Z0-9]{6}$'))
    OR (v.bank ? 'ifsc' AND v.bank->>'ifsc' !~ '^[A-Z]{4}0[A-Z0-9]{6}$')
    OR EXISTS(SELECT 1 FROM jsonb_each(v.bank) j WHERE j.key NOT IN ('upiId','bankName','accountHolder','accountNumber','ifsc') OR jsonb_typeof(j.value)<>'string' OR length(j.value#>>'{}')>120)
    THEN RAISE EXCEPTION 'invalid profile' USING ERRCODE='22023'; END IF;
  v.setup_complete:=length(v.owner_name)>0 AND length(regexp_replace(v.owner_phone,'[^0-9]','','g'))>=10 AND length(v.business_name)>0 AND length(v.template_id)>0;
  SELECT * INTO prior FROM public.owner_profiles WHERE business_id=b;
  previous:=to_jsonb(prior);
  after_row:=to_jsonb(v);
  sensitive:=COALESCE(prior.upi_id,'') IS DISTINCT FROM COALESCE(v.upi_id,'')
    OR COALESCE(prior.bank,'{}'::jsonb) IS DISTINCT FROM v.bank
    OR COALESCE(prior.gstin,'') IS DISTINCT FROM v.gstin;
  IF sensitive AND p_step_up IS DISTINCT FROM true THEN RAISE EXCEPTION 'step-up required' USING ERRCODE='P0428'; END IF;
  SELECT array_agg(k ORDER BY k) INTO changed FROM unnest(ARRAY['owner_name','owner_phone','owner_email','gstin','business_name','description','template_id','currency','timezone','upi_id','bank','setup_complete']) k
    WHERE previous->k IS DISTINCT FROM after_row->k;
  IF changed IS NULL THEN RETURN sornio_api.read_owner_profile(p_token,p_neon_user_id,b); END IF;
  UPDATE public.businesses SET name=COALESCE(NULLIF(v.business_name,''),'My Business'),business_type=NULLIF(v.template_id,''),description=NULLIF(v.description,''),currency=v.currency,timezone=v.timezone,updated_at=statement_timestamp() WHERE id=b;
  INSERT INTO public.owner_profiles(business_id,user_id,owner_name,owner_phone,owner_email,gstin,business_name,description,template_id,currency,timezone,upi_id,bank,setup_complete,updated_at)
  VALUES(b,COALESCE(prior.user_id,owner_id_value),v.owner_name,v.owner_phone,v.owner_email,v.gstin,v.business_name,v.description,v.template_id,v.currency,v.timezone,v.upi_id,v.bank,v.setup_complete,v.updated_at)
  ON CONFLICT(business_id) DO UPDATE SET owner_name=EXCLUDED.owner_name,owner_phone=EXCLUDED.owner_phone,owner_email=EXCLUDED.owner_email,gstin=EXCLUDED.gstin,business_name=EXCLUDED.business_name,description=EXCLUDED.description,template_id=EXCLUDED.template_id,currency=EXCLUDED.currency,timezone=EXCLUDED.timezone,upi_id=EXCLUDED.upi_id,bank=EXCLUDED.bank,setup_complete=EXCLUDED.setup_complete,updated_at=EXCLUDED.updated_at;
  INSERT INTO public.audit_logs(business_id,actor_user_id,entity_type,entity_id,action,details,source)
  VALUES(b,actor,'owner_profile',b,CASE WHEN prior.id IS NULL THEN 'profile.created' ELSE 'profile.updated' END,
    jsonb_build_object('fieldsChanged',to_jsonb(changed),'sensitiveChanged',sensitive),'database');
  RETURN sornio_api.read_owner_profile(p_token,p_neon_user_id,b);
END
$$;
RESET ROLE;
SET LOCAL ROLE sornio_neon_gateway_owner;
REVOKE CREATE ON SCHEMA sornio_api FROM sornio_neon_mutation_owner;
RESET ROLE;
COMMIT;
