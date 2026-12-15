-- R30.2 — make the cloud audit ledger append-only and bind client actors.
-- The application still owns the team/redeem audit notes; this migration does
-- not move those service-role writes into a SECURITY DEFINER function.

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'application';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.audit_logs'::regclass
      AND conname = 'audit_logs_source_check'
  ) THEN
    ALTER TABLE public.audit_logs
      ADD CONSTRAINT audit_logs_source_check
      CHECK (source IN ('application', 'database'));
  END IF;
END $$;

-- Audit rows are readable by members and appendable by the app roles only.
-- Table owners still have their maintenance privileges, but every row-level
-- UPDATE/DELETE reaches the immutable trigger below even under service_role.
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.audit_logs TO authenticated, service_role;

-- A PostgREST caller may supply actor_user_id and source in the JSON body; for
-- the authenticated database role neither value is trusted. Service-role app
-- writes retain their server-attributed actor, and database functions name
-- their source explicitly when they insert their own audit rows.
CREATE OR REPLACE FUNCTION public.audit_logs_bind_authenticated_actor()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' THEN
    NEW.actor_user_id := auth.uid();
    NEW.source := 'application';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS audit_logs_bind_authenticated_actor ON public.audit_logs;
CREATE TRIGGER audit_logs_bind_authenticated_actor
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_logs_bind_authenticated_actor();

CREATE OR REPLACE FUNCTION public.audit_logs_reject_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'audit log rows are immutable'
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_logs_reject_mutation();

-- Plan decisions happen inside the same transaction as the entitlement write.
-- The audit row therefore cannot be omitted by a client that calls this RPC.
CREATE OR REPLACE FUNCTION public.change_business_plan(p_action TEXT, p_code_hash TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  scope JSONB;
  b UUID;
  current_record JSONB;
  result JSONB;
  key_row plan_activation_keys%ROWTYPE;
  n BIGINT := floor(extract(epoch FROM now()));
  base_time BIGINT;
  finish BIGINT;
  used BIGINT;
BEGIN
  scope := ensure_owner_business();
  b := (scope->>'businessId')::uuid;
  IF scope->>'role' NOT IN ('owner','manager') THEN
    RAISE EXCEPTION 'owner or manager required' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM businesses WHERE id = b FOR UPDATE;
  SELECT record INTO current_record FROM business_plan_records WHERE business_id = b;
  used := COALESCE((current_record->>'trialUsedAt')::bigint, 0);

  IF p_action = 'start-trial' THEN
    IF used > 0 OR (current_record->>'planId' NOT IN ('starter','trial') AND (current_record->>'renewsAt')::bigint > n) THEN
      RAISE EXCEPTION 'trial already used or paid plan active' USING ERRCODE = '23505';
    END IF;
    result := jsonb_build_object('planId','trial','since',n,'renewsAt',0,'trialEndsAt',n+7*86400,'trialUsedAt',n,'activatedBy','self');
  ELSIF p_action = 'choose-plan' THEN
    result := jsonb_build_object('planId','starter','since',COALESCE((current_record->>'since')::bigint,n),'renewsAt',0,'trialEndsAt',0,'trialUsedAt',used,'activatedBy','self');
  ELSIF p_action = 'activate' THEN
    SELECT * INTO key_row FROM plan_activation_keys WHERE code_hash = p_code_hash AND business_id = b FOR UPDATE;
    IF NOT FOUND OR key_row.expires_at <= now() THEN
      RAISE EXCEPTION 'invalid activation key' USING ERRCODE = '22023';
    END IF;
    IF key_row.redeemed_at IS NOT NULL THEN
      IF current_record->>'reference' = key_row.payment_reference THEN
        RETURN current_record;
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
    UPDATE plan_activation_keys SET redeemed_at = now(), redeemed_by = auth.uid() WHERE code_hash = p_code_hash;
  ELSE
    RAISE EXCEPTION 'invalid plan action' USING ERRCODE = '22023';
  END IF;

  INSERT INTO business_plan_records(business_id, record)
  VALUES (b, result)
  ON CONFLICT (business_id) DO UPDATE SET record = EXCLUDED.record, updated_at = now();

  INSERT INTO public.audit_logs(
    business_id, actor_user_id, entity_type, entity_id, action, details, source
  ) VALUES (
    b,
    auth.uid(),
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

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.change_business_plan(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_business_plan(TEXT, TEXT) TO authenticated;
