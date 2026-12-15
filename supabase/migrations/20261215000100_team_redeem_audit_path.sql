-- The server route owns the one team-join audit note because it has the
-- verified provider user id. The deprecated client RPC must not emit a second
-- row attributed to auth.uid() (which is NULL when called via service_role).
-- The active redeem_team_invite_atomic RPC remains membership + invite
-- consumption only; app/api/team/redeem writes the single note after success.
CREATE OR REPLACE FUNCTION public.redeem_team_invite(p_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  invite public.team_invites%ROWTYPE;
  actor UUID := auth.uid();
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'sign in required' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::TEXT, 0));
  SELECT * INTO invite
  FROM public.team_invites
  WHERE code_hash = p_hash
  FOR UPDATE;
  IF NOT FOUND OR invite.used_at IS NOT NULL OR invite.revoked_at IS NOT NULL OR invite.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'invalid invitation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.business_members WHERE user_id = actor) THEN
    RAISE EXCEPTION 'account already belongs to a business';
  END IF;
  INSERT INTO public.business_members(business_id, user_id, role)
  VALUES (invite.business_id, actor, invite.role);
  UPDATE public.team_invites
  SET used_at = pg_catalog.now(), used_by = actor
  WHERE id = invite.id;
  RETURN pg_catalog.jsonb_build_object(
    'businessId', invite.business_id,
    'role', invite.role,
    'businessName', (SELECT name FROM public.businesses WHERE id = invite.business_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_team_invite(TEXT) FROM PUBLIC, anon, authenticated;
