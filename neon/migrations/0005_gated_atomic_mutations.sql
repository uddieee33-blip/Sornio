-- R31.4: staged atomic profile, plan and operating-record writes.
-- Apply ONLY after 0004 on the isolated migration branch.
-- No server EXECUTE grants for write functions; no actual data mutation.
-- This is a separate non-login definer with forced-RLS policies and narrowed
-- grants. _scope revalidates opaque provider session and tenant membership.
-- The p_step_up flag MUST originate from a server-verified, sid-bound proof;
-- it is never read from a request body. The restricted server LOGIN must
-- never be exposed to users. Do not grant write access before positive
-- provider/session and step-up qualification.
BEGIN;
CREATE ROLE sornio_neon_mutation_owner NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT sornio_neon_mutation_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE ON SCHEMA public TO sornio_neon_mutation_owner;
GRANT SELECT (id,owner_id,status,sync_generation,operating_sync_enabled), UPDATE (name,business_type,description,currency,timezone,updated_at,operating_sync_enabled) ON public.businesses TO sornio_neon_mutation_owner;
GRANT SELECT, INSERT ON public.owner_profiles TO sornio_neon_mutation_owner;
GRANT UPDATE (owner_name,owner_phone,owner_email,gstin,business_name,description,template_id,currency,timezone,upi_id,bank,setup_complete,updated_at) ON public.owner_profiles TO sornio_neon_mutation_owner;
GRANT SELECT, INSERT ON public.operating_records TO sornio_neon_mutation_owner;
GRANT UPDATE (data,revision,updated_at) ON public.operating_records TO sornio_neon_mutation_owner;
GRANT SELECT, INSERT ON public.business_plan_records TO sornio_neon_mutation_owner;
GRANT UPDATE (record,updated_at) ON public.business_plan_records TO sornio_neon_mutation_owner;
GRANT SELECT, UPDATE (redeemed_at,redeemed_by) ON public.plan_activation_keys TO sornio_neon_mutation_owner;
GRANT INSERT (business_id,actor_user_id,entity_type,entity_id,action,details,source) ON public.audit_logs TO sornio_neon_mutation_owner;
CREATE POLICY r314_write_read ON public.businesses FOR SELECT TO sornio_neon_mutation_owner USING(true);
CREATE POLICY r314_write_update ON public.businesses FOR UPDATE TO sornio_neon_mutation_owner USING(true) WITH CHECK(true);
CREATE POLICY r314_write_read ON public.owner_profiles FOR SELECT TO sornio_neon_mutation_owner USING(true);
CREATE POLICY r314_write_update ON public.owner_profiles FOR UPDATE TO sornio_neon_mutation_owner USING(true) WITH CHECK(true);
CREATE POLICY r314_write_read ON public.operating_records FOR SELECT TO sornio_neon_mutation_owner USING(true);
CREATE POLICY r314_write_update ON public.operating_records FOR UPDATE TO sornio_neon_mutation_owner USING(true) WITH CHECK(true);
CREATE POLICY r314_write_read ON public.business_plan_records FOR SELECT TO sornio_neon_mutation_owner USING(true);
CREATE POLICY r314_write_update ON public.business_plan_records FOR UPDATE TO sornio_neon_mutation_owner USING(true) WITH CHECK(true);
CREATE POLICY r314_write_read ON public.plan_activation_keys FOR SELECT TO sornio_neon_mutation_owner USING(true);
CREATE POLICY r314_write_update ON public.plan_activation_keys FOR UPDATE TO sornio_neon_mutation_owner USING(true) WITH CHECK(true);
CREATE POLICY r314_write_insert ON public.owner_profiles FOR INSERT TO sornio_neon_mutation_owner WITH CHECK(true);
CREATE POLICY r314_write_insert ON public.operating_records FOR INSERT TO sornio_neon_mutation_owner WITH CHECK(true);
CREATE POLICY r314_write_insert ON public.business_plan_records FOR INSERT TO sornio_neon_mutation_owner WITH CHECK(true);
CREATE POLICY r314_write_insert ON public.audit_logs FOR INSERT TO sornio_neon_mutation_owner WITH CHECK(true);
SET LOCAL ROLE sornio_neon_gateway_owner;
GRANT USAGE, CREATE ON SCHEMA sornio_api TO sornio_neon_mutation_owner;
GRANT EXECUTE ON FUNCTION sornio_api._scope(text,uuid,uuid), sornio_api.read_owner_profile(text,uuid,uuid), sornio_api.read_operating_snapshot(text,uuid,uuid) TO sornio_neon_mutation_owner;
RESET ROLE;
SET LOCAL ROLE sornio_neon_mutation_owner;

CREATE FUNCTION sornio_api.write_owner_profile(p_token text,p_neon_user_id uuid,p_business_id uuid,p_profile jsonb,p_step_up boolean)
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
  IF v.owner_name IS NULL OR length(v.owner_name)>120 OR v.owner_phone IS NULL OR v.owner_phone !~ '^[0-9]{0,15}$'
    OR v.owner_email IS NULL OR length(v.owner_email)>254 OR v.gstin IS NULL OR v.business_name IS NULL OR length(v.business_name)>120
    OR v.description IS NULL OR length(v.description)>600 OR v.template_id IS NULL OR length(v.template_id)>120
    OR v.currency IS NULL OR v.currency !~ '^[A-Z]{3}$' OR v.timezone IS NULL OR length(v.timezone)>120
    OR v.updated_at IS NULL OR v.updated_at<'2020-01-01'::timestamptz OR v.updated_at>'2100-01-01'::timestamptz
    OR (v.upi_id IS NOT NULL AND (length(v.upi_id)>60 OR v.upi_id !~ '^[A-Za-z0-9._-]+@[A-Za-z0-9]+$'))
    OR jsonb_typeof(v.bank) IS DISTINCT FROM 'object'
    OR EXISTS(SELECT 1 FROM jsonb_each(v.bank) j WHERE j.key NOT IN ('upiId','bankName','accountHolder','accountNumber','ifsc') OR jsonb_typeof(j.value)<>'string' OR length(j.value#>>'{}')>120)
    THEN RAISE EXCEPTION 'invalid profile' USING ERRCODE='22023'; END IF;
  v.setup_complete:=length(v.owner_name)>0 AND length(v.owner_phone)>=10 AND length(v.business_name)>0 AND length(v.template_id)>0;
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

CREATE FUNCTION sornio_api.sync_operating_records(p_token text,p_neon_user_id uuid,p_business_id uuid,p_generation bigint,p_changes jsonb) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b UUID:=p_business_id; actor UUID; changed integer:=0; g BIGINT; role_name TEXT; item JSONB; previous public.operating_records%ROWTYPE; k TEXT; ident TEXT; value JSONB; expected BIGINT;
BEGIN
  SELECT principal_id,member_role INTO actor,role_name FROM sornio_api._scope(p_token,p_neon_user_id,b);
  IF role_name IS NULL OR role_name NOT IN ('owner','manager') THEN RAISE EXCEPTION 'write permission required' USING ERRCODE='42501'; END IF;
  SELECT sync_generation INTO g FROM public.businesses WHERE id=b FOR UPDATE;
  SELECT principal_id,member_role INTO actor,role_name FROM sornio_api._scope(p_token,p_neon_user_id,b);
  IF role_name IS NULL OR role_name NOT IN ('owner','manager') OR g IS NULL THEN RAISE EXCEPTION 'write permission required' USING ERRCODE='42501'; END IF;
  IF p_generation IS NULL OR g<>p_generation THEN RAISE EXCEPTION 'stale business generation' USING ERRCODE='40001'; END IF;
  IF jsonb_typeof(p_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(p_changes)>10000 OR octet_length(p_changes::text)>8388608 THEN RAISE EXCEPTION 'invalid changes'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(p_changes) LOOP
    k:=item->>'kind';ident:=item->>'id';value:=item->'data';expected:=(item->>'revision')::bigint;
    IF k IS NULL OR k NOT IN ('products','transactions','customers','plans','members','subscriptions','reminderTemplates','invoices','paymentRecords','checkIns','scanEvents','biometricCredentials','appointments','stockMovements','audit','campaigns','settings') OR ident IS NULL OR length(ident) NOT BETWEEN 1 AND 160 OR jsonb_typeof(value) IS DISTINCT FROM 'object' OR expected IS NULL OR expected<0 THEN RAISE EXCEPTION 'invalid record'; END IF;
    IF k<>'settings' AND value->>'id' IS DISTINCT FROM ident THEN RAISE EXCEPTION 'record id mismatch'; END IF;
    IF k='settings' AND ident<>'settings' THEN RAISE EXCEPTION 'invalid settings key'; END IF;
    IF value ? 'businessId' AND value->>'businessId' IS DISTINCT FROM b::text THEN RAISE EXCEPTION 'tenant field mismatch' USING ERRCODE='42501'; END IF;
    IF k='transactions' AND (jsonb_typeof(value->'amount') IS DISTINCT FROM 'number' OR (value->>'amount')::numeric<0 OR scale((value->>'amount')::numeric)>2 OR abs((value->>'amount')::numeric)>90000000000 OR COALESCE(value->>'direction','') NOT IN ('in','out') OR COALESCE(value->>'type','') NOT IN ('sale','expense','payment','stock_adjustment','refund','transfer') OR COALESCE(value->>'account','') NOT IN ('cash','bank','upi','card','receivables','payables','revenue','expense','inventory','tax')) THEN RAISE EXCEPTION 'invalid transaction'; END IF;
    IF k='stockMovements' AND (jsonb_typeof(value->'delta') IS DISTINCT FROM 'number' OR value->>'productId' IS NULL) THEN RAISE EXCEPTION 'invalid stock movement'; END IF;
    IF k='paymentRecords' AND (jsonb_typeof(value->'amount') IS DISTINCT FROM 'number' OR (value->>'amount')::numeric<=0 OR scale((value->>'amount')::numeric)>2 OR (value->>'amount')::numeric>90000000000) THEN RAISE EXCEPTION 'invalid payment'; END IF;
    SELECT * INTO previous FROM public.operating_records WHERE business_id=b AND kind=k AND record_id=ident;
    IF FOUND THEN
      IF previous.data=value THEN CONTINUE; END IF;
      IF k IN ('transactions','stockMovements','paymentRecords','scanEvents','audit') THEN RAISE EXCEPTION 'ledger is append only' USING ERRCODE='40001'; END IF;
      IF previous.revision<>expected THEN RAISE EXCEPTION 'concurrent edit' USING ERRCODE='40001'; END IF;
      UPDATE public.operating_records SET data=value,revision=revision+1,updated_at=NOW() WHERE business_id=b AND kind=k AND record_id=ident;
    ELSE
      IF expected<>0 THEN RAISE EXCEPTION 'missing prior revision' USING ERRCODE='40001'; END IF;
      INSERT INTO public.operating_records(business_id,kind,record_id,data,created_by) VALUES(b,k,ident,value,actor);
    END IF;
    changed:=changed+1;
  END LOOP;
  -- All referenced products must belong to this same tenant's record set.
  IF EXISTS(SELECT 1 FROM public.operating_records m WHERE m.business_id=b AND m.kind='stockMovements' AND NOT EXISTS(SELECT 1 FROM public.operating_records p WHERE p.business_id=b AND p.kind='products' AND p.record_id=m.data->>'productId')) THEN RAISE EXCEPTION 'unknown stock item'; END IF;
  -- Serialize competing sales against the combined stock ledger, including
  -- movements uploaded by another device since this device last pulled.
  IF EXISTS(
    SELECT 1 FROM jsonb_array_elements(p_changes) x
    WHERE x->>'kind'='stockMovements' AND x->'data'->>'reason'='sale'
    AND (x->'data'->>'delta')::numeric<0
    AND (SELECT COALESCE(SUM((m.data->>'delta')::numeric),0) FROM public.operating_records m
      WHERE m.business_id=b AND m.kind='stockMovements'
      AND m.data->>'productId'=x->'data'->>'productId')<-0.0005
  ) THEN RAISE EXCEPTION 'sale exceeds available stock' USING ERRCODE='40001'; END IF;
  -- Concurrent collections may not overdraw a customer's account.
  IF EXISTS(
    SELECT 1 FROM public.operating_records c WHERE c.business_id=b AND c.kind='customers'
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes) x WHERE x->>'kind'='transactions' AND x->'data'->>'customerId'=c.record_id AND x->'data'->>'account'='receivables' AND x->'data'->>'direction'='out')
    AND COALESCE((c.data->>'openingBalance')::numeric,0)+COALESCE((SELECT SUM(CASE WHEN t.data->>'direction'='in' THEN 1 ELSE -1 END*(t.data->>'amount')::numeric) FROM public.operating_records t WHERE t.business_id=b AND t.kind='transactions' AND t.data->>'account'='receivables' AND t.data->>'customerId'=c.record_id),0)<-0.005
  ) THEN RAISE EXCEPTION 'customer collection exceeds dues' USING ERRCODE='40001'; END IF;
  IF EXISTS(SELECT 1 FROM public.operating_records i WHERE i.business_id=b AND i.kind='invoices' AND (SELECT COALESCE(SUM((p.data->>'amount')::numeric),0) FROM public.operating_records p WHERE p.business_id=b AND p.kind='paymentRecords' AND p.data->>'invoiceId'=i.record_id AND p.data->>'status' IN ('paid','partial'))>(i.data->>'totalAmount')::numeric+0.005) THEN RAISE EXCEPTION 'invoice overpaid' USING ERRCODE='40001'; END IF;
  UPDATE public.businesses SET operating_sync_enabled=TRUE WHERE id=b;
  IF changed>0 THEN
    INSERT INTO public.audit_logs(business_id,actor_user_id,entity_type,entity_id,action,details,source)
      VALUES(b,actor,'operating_records',b,'records.synced',jsonb_build_object('changed',changed,'generation',g),'database');
  END IF;
  RETURN sornio_api.read_operating_snapshot(p_token,p_neon_user_id,b);
END $$;

CREATE FUNCTION sornio_api.change_business_plan(p_token text,p_neon_user_id uuid,p_business_id uuid,p_action text,p_code_hash text,p_step_up boolean)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  b UUID:=p_business_id;
  actor UUID; member_role text;
  current_record JSONB;
  result JSONB;
  key_row public.plan_activation_keys%ROWTYPE;
  n BIGINT := floor(extract(epoch FROM now()));
  base_time BIGINT;
  finish BIGINT;
  used BIGINT;
BEGIN
  SELECT s.principal_id,s.member_role INTO actor,member_role FROM sornio_api._scope(p_token,p_neon_user_id,b) s;
  IF member_role IS NULL OR member_role NOT IN ('owner','manager') THEN RAISE EXCEPTION 'owner or manager required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.businesses WHERE id=b FOR UPDATE;
  SELECT s.principal_id,s.member_role INTO actor,member_role FROM sornio_api._scope(p_token,p_neon_user_id,b) s;
  IF member_role IS NULL OR member_role NOT IN ('owner','manager') THEN RAISE EXCEPTION 'owner or manager required' USING ERRCODE='42501'; END IF;
  SELECT record INTO current_record FROM public.business_plan_records WHERE business_id = b;
  used := COALESCE((current_record->>'trialUsedAt')::bigint, 0);

  IF p_action = 'start-trial' THEN
    IF used > 0 OR (current_record->>'planId' NOT IN ('starter','trial') AND (current_record->>'renewsAt')::bigint > n) THEN
      RAISE EXCEPTION 'trial already used or paid plan active' USING ERRCODE = '23505';
    END IF;
    result := jsonb_build_object('planId','trial','since',n,'renewsAt',0,'trialEndsAt',n+7*86400,'trialUsedAt',n,'activatedBy','self');
  ELSIF p_action = 'choose-plan' THEN
    result := jsonb_build_object('planId','starter','since',COALESCE((current_record->>'since')::bigint,n),'renewsAt',0,'trialEndsAt',0,'trialUsedAt',used,'activatedBy','self');
  ELSIF p_action = 'activate' THEN
    IF p_step_up IS DISTINCT FROM true THEN RAISE EXCEPTION 'step-up required' USING ERRCODE='P0428'; END IF;
    IF p_code_hash IS NULL OR p_code_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'invalid activation key' USING ERRCODE='22023'; END IF;
    SELECT * INTO key_row FROM public.plan_activation_keys WHERE code_hash = p_code_hash AND business_id = b FOR UPDATE;
    IF NOT FOUND OR key_row.expires_at <= now() THEN
      RAISE EXCEPTION 'invalid activation key' USING ERRCODE = '22023';
    END IF;
    IF key_row.redeemed_at IS NOT NULL THEN
      IF current_record->>'reference' = key_row.payment_reference THEN
        RETURN jsonb_build_object('businessId',b,'record',current_record);
      END IF;
      RAISE EXCEPTION 'activation key already used' USING ERRCODE = '22023';
    END IF;

    base_time := n;
    IF current_record->>'planId' = key_row.plan_id THEN
      base_time := GREATEST(n, COALESCE((current_record->>'renewsAt')::bigint, 0));
    END IF;
    finish := floor(extract(epoch FROM (to_timestamp(base_time) AT TIME ZONE 'UTC' + make_interval(months => key_row.months)) AT TIME ZONE 'UTC'));
    result := jsonb_build_object(
      'planId', key_row.plan_id,
      'since', CASE WHEN current_record->>'planId' = key_row.plan_id THEN COALESCE((current_record->>'since')::bigint,n) ELSE n END,
      'renewsAt', finish,
      'trialEndsAt', 0,
      'trialUsedAt', used,
      'activatedBy', 'activation-code',
      'reference', key_row.payment_reference,
      'priceLockedUntil', floor(extract(epoch FROM (to_timestamp(n) AT TIME ZONE 'UTC' + make_interval(months => GREATEST(key_row.months,12))) AT TIME ZONE 'UTC'))
    );
    UPDATE public.plan_activation_keys SET redeemed_at = now(), redeemed_by = actor WHERE code_hash = p_code_hash;
  ELSE
    RAISE EXCEPTION 'invalid plan action' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.business_plan_records(business_id, record)
  VALUES (b, result)
  ON CONFLICT (business_id) DO UPDATE SET record = EXCLUDED.record, updated_at = now();

  INSERT INTO public.audit_logs(
    business_id, actor_user_id, entity_type, entity_id, action, details, source
  ) VALUES (
    b,
    actor,
    'business_plan',
    b,
    'plan.' || p_action,
    jsonb_strip_nulls(jsonb_build_object(
      'previousPlanId', current_record->>'planId',
      'planId', result->>'planId',
      'renewsAt', result->>'renewsAt'
    )),
    'database'
  );

  RETURN jsonb_build_object('businessId',b,'record',result);
END;
$$;


REVOKE ALL ON FUNCTION sornio_api.write_owner_profile(text,uuid,uuid,jsonb,boolean), sornio_api.sync_operating_records(text,uuid,uuid,bigint,jsonb), sornio_api.change_business_plan(text,uuid,uuid,text,text,boolean) FROM PUBLIC;
RESET ROLE;
SET LOCAL ROLE sornio_neon_gateway_owner;
REVOKE CREATE ON SCHEMA sornio_api FROM sornio_neon_mutation_owner;
RESET ROLE;
COMMIT;
