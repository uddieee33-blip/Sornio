-- R31.2: synthetic-only positive/negative activation contract.
-- Uses the actual non-login role and forced RLS fixture tables; never writes
-- managed Auth tables or activates real principals. Subtransaction rolls back.
BEGIN;
SET LOCAL ROLE sornio_neon_enrollment_owner;
DO $test$
BEGIN
  BEGIN
    EXECUTE $fixture$CREATE TEMP TABLE r31e_user(id uuid PRIMARY KEY,email text,"emailVerified" boolean,banned boolean) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31e_session(id uuid PRIMARY KEY,"userId" uuid,token text UNIQUE,"expiresAt" timestamptz,"impersonatedBy" text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31e_account("userId" uuid,"providerId" text,password text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31e_map(legacy_user_id uuid PRIMARY KEY,neon_user_id uuid UNIQUE,re_enrollment_state text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31e_principal(id uuid PRIMARY KEY,re_enrollment_state text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31e_snapshot(source_table text,payload text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31e_audit(legacy_user_id uuid PRIMARY KEY,neon_user_id uuid UNIQUE,provider_session_id uuid,completed_at timestamptz DEFAULT statement_timestamp()) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31e_user VALUES ('10000000-0000-4000-8000-000000000001','fixture-0@example.invalid',true,false),('10000000-0000-4000-8000-000000000002','wrong@example.invalid',true,false),('10000000-0000-4000-8000-000000000003','fixture-2@example.invalid',false,false),('10000000-0000-4000-8000-000000000004','fixture-3@example.invalid',true,false),('10000000-0000-4000-8000-000000000005','fixture-4@example.invalid',true,false),('10000000-0000-4000-8000-000000000006','fixture-5@example.invalid',true,true),('10000000-0000-4000-8000-000000000007','fixture-6@example.invalid',true,false),('10000000-0000-4000-8000-000000000008','fixture-7@example.invalid',true,false),('10000000-0000-4000-8000-000000000009','fixture-8@example.invalid',true,false)$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31e_session VALUES ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','synthetic-enrollment-session-1-0123456789',statement_timestamp() + interval '1 hour',NULL),('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','synthetic-enrollment-session-2-0123456789',statement_timestamp() + interval '1 hour',NULL),('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003','synthetic-enrollment-session-3-0123456789',statement_timestamp() + interval '1 hour',NULL),('30000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004','synthetic-enrollment-session-4-0123456789',statement_timestamp() + interval '1 hour',NULL),('30000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000005','synthetic-enrollment-session-5-0123456789',statement_timestamp() - interval '1 hour',NULL),('30000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000006','synthetic-enrollment-session-6-0123456789',statement_timestamp() + interval '1 hour',NULL),('30000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000007','synthetic-enrollment-session-7-0123456789',statement_timestamp() + interval '1 hour','synthetic-impersonation'),('30000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000008','synthetic-enrollment-session-8-0123456789',statement_timestamp() + interval '1 hour',NULL),('30000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000009','synthetic-enrollment-session-9-0123456789',statement_timestamp() + interval '1 hour',NULL),('30000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000009','synthetic-enrollment-session-10-0123456789',statement_timestamp() + interval '1 hour',NULL)$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31e_account VALUES ('10000000-0000-4000-8000-000000000001','credential','synthetic-hash-not-real'),('10000000-0000-4000-8000-000000000002','credential','synthetic-hash-not-real'),('10000000-0000-4000-8000-000000000003','credential','synthetic-hash-not-real'),('10000000-0000-4000-8000-000000000004','credential',NULL),('10000000-0000-4000-8000-000000000005','credential','synthetic-hash-not-real'),('10000000-0000-4000-8000-000000000006','credential','synthetic-hash-not-real'),('10000000-0000-4000-8000-000000000007','credential','synthetic-hash-not-real'),('10000000-0000-4000-8000-000000000008','credential','synthetic-hash-not-real'),('10000000-0000-4000-8000-000000000009','credential','synthetic-hash-not-real')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31e_map VALUES ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','pending'),('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','pending'),('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003','pending'),('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004','pending'),('20000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000005','pending'),('20000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000006','pending'),('20000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000007','pending'),('20000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000008','verified'),('20000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000009','pending')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31e_principal VALUES ('20000000-0000-4000-8000-000000000001','pending'),('20000000-0000-4000-8000-000000000002','pending'),('20000000-0000-4000-8000-000000000003','pending'),('20000000-0000-4000-8000-000000000004','pending'),('20000000-0000-4000-8000-000000000005','pending'),('20000000-0000-4000-8000-000000000006','pending'),('20000000-0000-4000-8000-000000000007','pending'),('20000000-0000-4000-8000-000000000008','pending'),('20000000-0000-4000-8000-000000000009','pending')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31e_snapshot VALUES ('auth.users.identity_metadata', '[{"id":"20000000-0000-4000-8000-000000000001","email":"fixture-0@example.invalid"},{"id":"20000000-0000-4000-8000-000000000002","email":"fixture-1@example.invalid"},{"id":"20000000-0000-4000-8000-000000000003","email":"fixture-2@example.invalid"},{"id":"20000000-0000-4000-8000-000000000004","email":"fixture-3@example.invalid"},{"id":"20000000-0000-4000-8000-000000000005","email":"fixture-4@example.invalid"},{"id":"20000000-0000-4000-8000-000000000006","email":"fixture-5@example.invalid"},{"id":"20000000-0000-4000-8000-000000000007","email":"fixture-6@example.invalid"},{"id":"20000000-0000-4000-8000-000000000008","email":"fixture-7@example.invalid"}]')$fixture$;
    EXECUTE $fixture$ALTER TABLE pg_temp.r31e_map ENABLE ROW LEVEL SECURITY$fixture$;
    EXECUTE $fixture$ALTER TABLE pg_temp.r31e_map FORCE ROW LEVEL SECURITY$fixture$;
    EXECUTE $fixture$ALTER TABLE pg_temp.r31e_principal ENABLE ROW LEVEL SECURITY$fixture$;
    EXECUTE $fixture$ALTER TABLE pg_temp.r31e_principal FORCE ROW LEVEL SECURITY$fixture$;
    EXECUTE $fixture$ALTER TABLE pg_temp.r31e_snapshot ENABLE ROW LEVEL SECURITY$fixture$;
    EXECUTE $fixture$ALTER TABLE pg_temp.r31e_snapshot FORCE ROW LEVEL SECURITY$fixture$;
    EXECUTE $fixture$ALTER TABLE pg_temp.r31e_audit ENABLE ROW LEVEL SECURITY$fixture$;
    EXECUTE $fixture$ALTER TABLE pg_temp.r31e_audit FORCE ROW LEVEL SECURITY$fixture$;
    EXECUTE $fixture$CREATE POLICY e_read_map ON pg_temp.r31e_map FOR SELECT USING(true)$fixture$;
    EXECUTE $fixture$CREATE POLICY e_update_map ON pg_temp.r31e_map FOR UPDATE USING (re_enrollment_state='pending') WITH CHECK(re_enrollment_state='verified')$fixture$;
    EXECUTE $fixture$CREATE POLICY e_read_principal ON pg_temp.r31e_principal FOR SELECT USING(true)$fixture$;
    EXECUTE $fixture$CREATE POLICY e_update_principal ON pg_temp.r31e_principal FOR UPDATE USING(re_enrollment_state='pending') WITH CHECK(re_enrollment_state='active')$fixture$;
    EXECUTE $fixture$CREATE POLICY e_read_snapshot ON pg_temp.r31e_snapshot FOR SELECT USING(source_table='auth.users.identity_metadata')$fixture$;
    EXECUTE $fixture$CREATE POLICY e_insert_audit ON pg_temp.r31e_audit FOR INSERT WITH CHECK(true)$fixture$;
    EXECUTE $fixture$CREATE POLICY e_test_read_audit ON pg_temp.r31e_audit FOR SELECT USING(true)$fixture$;
    EXECUTE $fixture$CREATE FUNCTION pg_temp.complete_re_enrollment(p_token text,p_neon_user_id uuid)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE old_id uuid; provider_sid uuid; map_state text; principal_state text; affected integer;
BEGIN
  SELECT m.legacy_user_id,s.id,m.re_enrollment_state,p.re_enrollment_state
    INTO old_id,provider_sid,map_state,principal_state
  FROM pg_temp.r31e_session s
  JOIN pg_temp.r31e_user u ON u.id=s."userId"
  JOIN pg_temp.r31e_map m ON m.neon_user_id=u.id
  JOIN pg_temp.r31e_principal p ON p.id=m.legacy_user_id
  WHERE length(p_token) BETWEEN 20 AND 512 AND s.token=p_token AND u.id=p_neon_user_id
    AND s."expiresAt">statement_timestamp() AND s."impersonatedBy" IS NULL
    AND u.banned IS NOT TRUE AND u."emailVerified"
    AND EXISTS(SELECT 1 FROM pg_temp.r31e_account a WHERE a."userId"=u.id
      AND a."providerId"='credential' AND a.password IS NOT NULL AND length(a.password)>0)
    AND EXISTS(
      SELECT 1 FROM pg_temp.r31e_snapshot snap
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
      SELECT 1 FROM pg_temp.r31e_session s JOIN pg_temp.r31e_user u ON u.id=s."userId"
      JOIN pg_temp.r31e_map m ON m.neon_user_id=u.id
      JOIN pg_temp.r31e_principal p ON p.id=m.legacy_user_id
      WHERE length(p_token) BETWEEN 20 AND 512 AND s.token=p_token AND u.id=p_neon_user_id
        AND s."expiresAt">statement_timestamp() AND s."impersonatedBy" IS NULL
        AND u.banned IS NOT TRUE AND u."emailVerified"
        AND m.re_enrollment_state='verified' AND p.re_enrollment_state='active'
        AND EXISTS(SELECT 1 FROM pg_temp.r31e_account a WHERE a."userId"=u.id AND a."providerId"='credential' AND a.password IS NOT NULL AND length(a.password)>0)
        AND EXISTS(SELECT 1 FROM pg_temp.r31e_snapshot snap
          CROSS JOIN LATERAL jsonb_to_recordset(snap.payload::jsonb) AS src(id uuid,email text)
          WHERE snap.source_table='auth.users.identity_metadata' AND src.id=m.legacy_user_id
            AND length(btrim(src.email))>0 AND lower(btrim(src.email))=lower(btrim(u.email))))
    THEN RETURN 'active'; END IF;
    RETURN 'denied';
  END IF;
  -- Both rows are locked, exact single-row transition with a mandatory audit.
  UPDATE pg_temp.r31e_map SET re_enrollment_state='verified'
    WHERE legacy_user_id=old_id AND neon_user_id=p_neon_user_id AND re_enrollment_state='pending';
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'enrollment state transition refused' USING ERRCODE='42501'; END IF;
  UPDATE pg_temp.r31e_principal SET re_enrollment_state='active'
    WHERE id=old_id AND re_enrollment_state='pending';
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'principal state transition refused' USING ERRCODE='42501'; END IF;
  INSERT INTO pg_temp.r31e_audit(legacy_user_id,neon_user_id,provider_session_id)
    VALUES(old_id,p_neon_user_id,provider_sid);
  RETURN 'active';
END
$$$fixture$;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'enrollment fixture failed: verified original email and password transition'; END IF;
    IF ((SELECT re_enrollment_state FROM pg_temp.r31e_map WHERE legacy_user_id='20000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM 'verified' THEN RAISE EXCEPTION 'enrollment fixture failed: mapping verified'; END IF;
    IF ((SELECT re_enrollment_state FROM pg_temp.r31e_principal WHERE id='20000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'enrollment fixture failed: principal active'; END IF;
    IF ((SELECT count(*) FROM pg_temp.r31e_audit)) IS DISTINCT FROM 1::bigint THEN RAISE EXCEPTION 'enrollment fixture failed: audit written exactly once'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'enrollment fixture failed: idempotent retry'; END IF;
    IF ((SELECT count(*) FROM pg_temp.r31e_audit)) IS DISTINCT FROM 1::bigint THEN RAISE EXCEPTION 'enrollment fixture failed: no duplicate audit'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-2-0123456789','10000000-0000-4000-8000-000000000002'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: email mismatch denied'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-3-0123456789','10000000-0000-4000-8000-000000000003'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: unverified denied'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-4-0123456789','10000000-0000-4000-8000-000000000004'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: no password denied'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-5-0123456789','10000000-0000-4000-8000-000000000005'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: expired denied'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-6-0123456789','10000000-0000-4000-8000-000000000006'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: banned denied'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-7-0123456789','10000000-0000-4000-8000-000000000007'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: impersonation denied'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-8-0123456789','10000000-0000-4000-8000-000000000008'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: inconsistent state denied'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-9-0123456789','10000000-0000-4000-8000-000000000009'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: missing source identity denied'; END IF;
    IF (pg_temp.complete_re_enrollment('synthetic-enrollment-session-1-0123456789','10000000-0000-4000-8000-000000000002'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'enrollment fixture failed: token subject mismatch'; END IF;
    IF ((SELECT count(*) FROM pg_temp.r31e_principal WHERE re_enrollment_state='active')) IS DISTINCT FROM 1::bigint THEN RAISE EXCEPTION 'enrollment fixture failed: no other principals activated'; END IF;
    IF ((SELECT count(*) FROM pg_temp.r31e_audit)) IS DISTINCT FROM 1::bigint THEN RAISE EXCEPTION 'enrollment fixture failed: no audit side effect on rejection'; END IF;
    RAISE EXCEPTION USING ERRCODE='ZX002',MESSAGE='rollback enrollment fixture';
  EXCEPTION WHEN SQLSTATE 'ZX002' THEN
    RAISE NOTICE 'R31: 17 enrollment assertions passed; fixtures rolled back';
  END;
END
$test$;
RESET ROLE;
ROLLBACK;
