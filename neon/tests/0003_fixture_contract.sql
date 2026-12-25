-- R31.1: synthetic SQL contract; no actual Neon Auth table writes.
-- Exact gateway function bodies rewritten only to reference pg_temp fixtures.
-- All fixtures/functions are rolled back by the final sentinel subtransaction.
-- Run after 0003 or on an empty PostgreSQL 17 test database.
DO $test$
BEGIN
  BEGIN
    EXECUTE $fixture$CREATE TEMP TABLE r31_session(id uuid PRIMARY KEY,"userId" uuid,token text UNIQUE,"expiresAt" timestamptz,"impersonatedBy" text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_user(id uuid PRIMARY KEY,"emailVerified" boolean,banned boolean) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_account("userId" uuid,"providerId" text,password text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_identity_map(legacy_user_id uuid,neon_user_id uuid,re_enrollment_state text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_principals(id uuid,re_enrollment_state text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_members(business_id uuid,user_id uuid,role text) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_businesses(id uuid,status text,sync_generation bigint) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_profiles(id uuid,business_id uuid,user_id uuid,owner_name text,owner_phone text,owner_email text,gstin text,business_name text,description text,template_id text,currency text,timezone text,upi_id text,bank jsonb,setup_complete boolean,created_at timestamptz,updated_at timestamptz) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_plans(business_id uuid,record jsonb) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$CREATE TEMP TABLE r31_records(business_id uuid,kind text,record_id text,data jsonb,revision bigint) ON COMMIT DROP$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_user VALUES ('10000000-0000-4000-8000-000000000001'::uuid,true,false),('10000000-0000-4000-8000-000000000002'::uuid,true,false),('10000000-0000-4000-8000-000000000003'::uuid,true,false),('10000000-0000-4000-8000-000000000004'::uuid,true,false),('10000000-0000-4000-8000-000000000005'::uuid,true,true),('10000000-0000-4000-8000-000000000006'::uuid,false,false),('10000000-0000-4000-8000-000000000007'::uuid,true,false)$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_account VALUES ('10000000-0000-4000-8000-000000000001'::uuid,'credential','synthetic-not-a-password-hash'),('10000000-0000-4000-8000-000000000002'::uuid,'credential','synthetic-not-a-password-hash'),('10000000-0000-4000-8000-000000000003'::uuid,'credential','synthetic-not-a-password-hash'),('10000000-0000-4000-8000-000000000004'::uuid,'credential','synthetic-not-a-password-hash'),('10000000-0000-4000-8000-000000000005'::uuid,'credential','synthetic-not-a-password-hash'),('10000000-0000-4000-8000-000000000006'::uuid,'credential','synthetic-not-a-password-hash')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_identity_map VALUES ('20000000-0000-4000-8000-000000000001'::uuid,'10000000-0000-4000-8000-000000000001'::uuid,'verified'),('20000000-0000-4000-8000-000000000002'::uuid,'10000000-0000-4000-8000-000000000002'::uuid,'verified'),('20000000-0000-4000-8000-000000000003'::uuid,'10000000-0000-4000-8000-000000000003'::uuid,'verified'),('20000000-0000-4000-8000-000000000004'::uuid,'10000000-0000-4000-8000-000000000004'::uuid,'pending'),('20000000-0000-4000-8000-000000000005'::uuid,'10000000-0000-4000-8000-000000000005'::uuid,'verified'),('20000000-0000-4000-8000-000000000006'::uuid,'10000000-0000-4000-8000-000000000006'::uuid,'verified'),('20000000-0000-4000-8000-000000000007'::uuid,'10000000-0000-4000-8000-000000000007'::uuid,'verified')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_principals VALUES ('20000000-0000-4000-8000-000000000001'::uuid,'active'),('20000000-0000-4000-8000-000000000002'::uuid,'active'),('20000000-0000-4000-8000-000000000003'::uuid,'active'),('20000000-0000-4000-8000-000000000004'::uuid,'pending'),('20000000-0000-4000-8000-000000000005'::uuid,'active'),('20000000-0000-4000-8000-000000000006'::uuid,'active'),('20000000-0000-4000-8000-000000000007'::uuid,'active')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_businesses VALUES ('30000000-0000-4000-8000-000000000001'::uuid,'active',7),('30000000-0000-4000-8000-000000000002'::uuid,'active',8),('30000000-0000-4000-8000-000000000003'::uuid,'inactive',0)$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_members VALUES ('30000000-0000-4000-8000-000000000001'::uuid,'20000000-0000-4000-8000-000000000001'::uuid,'owner'),('30000000-0000-4000-8000-000000000002'::uuid,'20000000-0000-4000-8000-000000000002'::uuid,'owner'),('30000000-0000-4000-8000-000000000001'::uuid,'20000000-0000-4000-8000-000000000003'::uuid,'staff'),('30000000-0000-4000-8000-000000000001'::uuid,'20000000-0000-4000-8000-000000000004'::uuid,'owner'),('30000000-0000-4000-8000-000000000001'::uuid,'20000000-0000-4000-8000-000000000005'::uuid,'owner'),('30000000-0000-4000-8000-000000000001'::uuid,'20000000-0000-4000-8000-000000000006'::uuid,'owner'),('30000000-0000-4000-8000-000000000001'::uuid,'20000000-0000-4000-8000-000000000007'::uuid,'owner'),('30000000-0000-4000-8000-000000000003'::uuid,'20000000-0000-4000-8000-000000000001'::uuid,'manager')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_session VALUES ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'::uuid,'synthetic-only-session-token-1-0123456789',statement_timestamp() + interval '1 hour',NULL),('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002'::uuid,'synthetic-only-session-token-2-0123456789',statement_timestamp() + interval '1 hour',NULL),('40000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003'::uuid,'synthetic-only-session-token-3-0123456789',statement_timestamp() + interval '1 hour',NULL),('40000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004'::uuid,'synthetic-only-session-token-4-0123456789',statement_timestamp() + interval '1 hour',NULL),('40000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000005'::uuid,'synthetic-only-session-token-5-0123456789',statement_timestamp() + interval '1 hour',NULL),('40000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000006'::uuid,'synthetic-only-session-token-6-0123456789',statement_timestamp() + interval '1 hour',NULL),('40000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000007'::uuid,'synthetic-only-session-token-7-0123456789',statement_timestamp() + interval '1 hour',NULL),('40000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000001'::uuid,'synthetic-only-session-token-8-0123456789',statement_timestamp() - interval '1 hour',NULL),('40000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000001'::uuid,'synthetic-only-session-token-9-0123456789',statement_timestamp() + interval '1 hour','synthetic-impersonator')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_plans VALUES ('30000000-0000-4000-8000-000000000001'::uuid,'{"planId":"fixture-a"}'),('30000000-0000-4000-8000-000000000002'::uuid,'{"planId":"fixture-b"}')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_profiles(id,business_id,user_id,owner_name,bank) VALUES ('50000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001'::uuid,'20000000-0000-4000-8000-000000000001'::uuid,'Fixture A','{}'),('50000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002'::uuid,'20000000-0000-4000-8000-000000000002'::uuid,'Fixture B','{}')$fixture$;
    EXECUTE $fixture$INSERT INTO pg_temp.r31_records VALUES ('30000000-0000-4000-8000-000000000001'::uuid,'products','fixture-product-a','{"name":"Fixture A"}',1),('30000000-0000-4000-8000-000000000002'::uuid,'products','fixture-product-b','{"name":"Fixture B"}',2)$fixture$;
    EXECUTE $fixture$CREATE FUNCTION pg_temp._session_subject(p_token text,p_neon_user_id uuid)
RETURNS TABLE (principal_id uuid, provider_session_id uuid, expires_at timestamptz, email_verified boolean, has_password boolean, mapping_state text, principal_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT m.legacy_user_id,s.id,s."expiresAt",u."emailVerified",
        EXISTS(SELECT 1 FROM pg_temp.r31_account a WHERE a."userId"=u.id AND a."providerId"='credential' AND a.password IS NOT NULL AND length(a.password)>0),
        m.re_enrollment_state,p.re_enrollment_state
 FROM pg_temp.r31_session s
 JOIN pg_temp.r31_user u ON u.id=s."userId"
 JOIN pg_temp.r31_identity_map m ON m.neon_user_id=u.id
 JOIN pg_temp.r31_principals p ON p.id=m.legacy_user_id
 WHERE length(p_token) BETWEEN 20 AND 512 AND s.token=p_token AND u.id=p_neon_user_id
   AND s."expiresAt">statement_timestamp() AND s."impersonatedBy" IS NULL AND u.banned IS NOT TRUE
$$$fixture$;
    EXECUTE $fixture$CREATE FUNCTION pg_temp._scope(p_token text,p_neon_user_id uuid,p_business_id uuid)
RETURNS TABLE(principal_id uuid, member_role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT s.principal_id,m.role FROM pg_temp._session_subject(p_token,p_neon_user_id) s
 JOIN pg_temp.r31_members m ON m.user_id=s.principal_id
 JOIN pg_temp.r31_businesses b ON b.id=m.business_id
 WHERE b.id=p_business_id AND b.status='active' AND s.email_verified AND s.has_password
   AND s.mapping_state='verified' AND s.principal_state='active'
$$$fixture$;
    EXECUTE $fixture$CREATE FUNCTION pg_temp.enrollment_status(p_token text,p_neon_user_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT COALESCE((SELECT CASE
   WHEN NOT email_verified THEN 'verification_required'
   WHEN NOT has_password THEN 'password_required'
   WHEN mapping_state='verified' AND principal_state='active' THEN 'active'
   WHEN mapping_state='pending' AND principal_state='pending' THEN 'ready_for_review'
   ELSE 'denied' END
 FROM pg_temp._session_subject(p_token,p_neon_user_id)), 'denied')
$$$fixture$;
    EXECUTE $fixture$CREATE FUNCTION pg_temp.session_context(p_token text,p_neon_user_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT jsonb_build_object(
   'userId',s.principal_id,'sessionId',s.provider_session_id,
   'expiresAt',floor(extract(epoch from s.expires_at)),
   'memberships',(SELECT COALESCE(jsonb_agg(jsonb_build_object('businessId',m.business_id,'role',m.role) ORDER BY m.business_id),'[]'::jsonb) FROM pg_temp.r31_members m JOIN pg_temp.r31_businesses b ON b.id=m.business_id WHERE m.user_id=s.principal_id AND b.status='active'))
 FROM pg_temp._session_subject(p_token,p_neon_user_id) s
 WHERE s.email_verified AND s.has_password AND s.mapping_state='verified' AND s.principal_state='active'
 AND EXISTS(SELECT 1 FROM pg_temp.r31_members m JOIN pg_temp.r31_businesses b ON b.id=m.business_id WHERE m.user_id=s.principal_id AND b.status='active')
$$$fixture$;
    EXECUTE $fixture$CREATE FUNCTION pg_temp.read_business_plan(p_token text,p_neon_user_id uuid,p_business_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT jsonb_build_object('businessId',p_business_id,'record',(SELECT record FROM pg_temp.r31_plans WHERE business_id=p_business_id))
 WHERE EXISTS(SELECT 1 FROM pg_temp._scope(p_token,p_neon_user_id,p_business_id))
$$$fixture$;
    EXECUTE $fixture$CREATE FUNCTION pg_temp.read_owner_profile(p_token text,p_neon_user_id uuid,p_business_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT jsonb_build_object('businessId',p_business_id,'profile',(
  SELECT jsonb_build_object('id',id,'business_id',business_id,'user_id',user_id,'owner_name',owner_name,'owner_phone',owner_phone,
  'owner_email',owner_email,'gstin',gstin,'business_name',business_name,'description',description,'template_id',template_id,
  'currency',currency,'timezone',timezone,'upi_id',upi_id,'bank',bank,'setup_complete',setup_complete,'created_at',created_at,'updated_at',updated_at)
  FROM pg_temp.r31_profiles WHERE business_id=p_business_id))
 WHERE EXISTS(SELECT 1 FROM pg_temp._scope(p_token,p_neon_user_id,p_business_id) WHERE member_role IN ('owner','manager'))
$$$fixture$;
    EXECUTE $fixture$CREATE FUNCTION pg_temp.read_operating_snapshot(p_token text,p_neon_user_id uuid,p_business_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
 SELECT jsonb_build_object('businessId',b.id,'generation',b.sync_generation,'records',
   COALESCE((SELECT jsonb_agg(jsonb_build_object('kind',r.kind,'id',r.record_id,'data',r.data,'revision',r.revision) ORDER BY r.kind,r.record_id) FROM pg_temp.r31_records r WHERE r.business_id=b.id),'[]'::jsonb))
 FROM pg_temp.r31_businesses b
 WHERE b.id=p_business_id AND EXISTS(SELECT 1 FROM pg_temp._scope(p_token,p_neon_user_id,p_business_id) WHERE member_role IN ('owner','manager'))
$$$fixture$;
    IF (pg_temp.session_context('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid)->>'userId') IS DISTINCT FROM '20000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'fixture assertion failed: stable mapped owner identity'; END IF;
    IF (jsonb_array_length(pg_temp.session_context('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid)->'memberships')) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'fixture assertion failed: inactive membership excluded'; END IF;
    IF (pg_temp.read_business_plan('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid,'30000000-0000-4000-8000-000000000001'::uuid)->'record'->>'planId') IS DISTINCT FROM 'fixture-a' THEN RAISE EXCEPTION 'fixture assertion failed: owner plan read'; END IF;
    IF (pg_temp.read_owner_profile('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid,'30000000-0000-4000-8000-000000000001'::uuid)->'profile'->>'owner_name') IS DISTINCT FROM 'Fixture A' THEN RAISE EXCEPTION 'fixture assertion failed: owner profile read'; END IF;
    IF (pg_temp.read_operating_snapshot('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid,'30000000-0000-4000-8000-000000000001'::uuid)->'records'->0->>'id') IS DISTINCT FROM 'fixture-product-a' THEN RAISE EXCEPTION 'fixture assertion failed: owner snapshot tenant A only'; END IF;
    IF (pg_temp.read_operating_snapshot('synthetic-only-session-token-2-0123456789','10000000-0000-4000-8000-000000000002'::uuid,'30000000-0000-4000-8000-000000000002'::uuid)->'records'->0->>'id') IS DISTINCT FROM 'fixture-product-b' THEN RAISE EXCEPTION 'fixture assertion failed: owner snapshot tenant B only'; END IF;
    IF (pg_temp.read_business_plan('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid,'30000000-0000-4000-8000-000000000002'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: read_business_plan cross tenant denied'; END IF;
    IF (pg_temp.read_owner_profile('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid,'30000000-0000-4000-8000-000000000002'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: read_owner_profile cross tenant denied'; END IF;
    IF (pg_temp.read_operating_snapshot('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid,'30000000-0000-4000-8000-000000000002'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: read_operating_snapshot cross tenant denied'; END IF;
    IF (pg_temp.read_business_plan('synthetic-only-session-token-3-0123456789','10000000-0000-4000-8000-000000000003'::uuid,'30000000-0000-4000-8000-000000000001'::uuid)->'record'->>'planId') IS DISTINCT FROM 'fixture-a' THEN RAISE EXCEPTION 'fixture assertion failed: staff plan read'; END IF;
    IF (pg_temp.read_owner_profile('synthetic-only-session-token-3-0123456789','10000000-0000-4000-8000-000000000003'::uuid,'30000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: staff profile denied'; END IF;
    IF (pg_temp.read_operating_snapshot('synthetic-only-session-token-3-0123456789','10000000-0000-4000-8000-000000000003'::uuid,'30000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: staff full snapshot denied'; END IF;
    IF (pg_temp.enrollment_status('synthetic-only-session-token-4-0123456789','10000000-0000-4000-8000-000000000004'::uuid)) IS DISTINCT FROM 'ready_for_review' THEN RAISE EXCEPTION 'fixture assertion failed: completed proof still pending activation'; END IF;
    IF (pg_temp.session_context('synthetic-only-session-token-4-0123456789','10000000-0000-4000-8000-000000000004'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: pending mapped owner denied'; END IF;
    IF (pg_temp.enrollment_status('synthetic-only-session-token-5-0123456789','10000000-0000-4000-8000-000000000005'::uuid)) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'fixture assertion failed: banned denied'; END IF;
    IF (pg_temp.enrollment_status('synthetic-only-session-token-6-0123456789','10000000-0000-4000-8000-000000000006'::uuid)) IS DISTINCT FROM 'verification_required' THEN RAISE EXCEPTION 'fixture assertion failed: unverified email'; END IF;
    IF (pg_temp.enrollment_status('synthetic-only-session-token-7-0123456789','10000000-0000-4000-8000-000000000007'::uuid)) IS DISTINCT FROM 'password_required' THEN RAISE EXCEPTION 'fixture assertion failed: no password credential'; END IF;
    IF (pg_temp.session_context('synthetic-only-session-token-8-0123456789','10000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: expired session denied'; END IF;
    IF (pg_temp.session_context('synthetic-only-session-token-9-0123456789','10000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: impersonation denied'; END IF;
    IF (pg_temp.session_context('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000002'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: token/subject mismatch denied'; END IF;
    IF (pg_temp.session_context('synthetic-revoked-token-no-row','10000000-0000-4000-8000-000000000001'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: revoked session denied'; END IF;
    IF (pg_temp.read_business_plan('synthetic-only-session-token-1-0123456789','10000000-0000-4000-8000-000000000001'::uuid,'30000000-0000-4000-8000-000000000003'::uuid)) IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'fixture assertion failed: inactive business denied'; END IF;
    RAISE EXCEPTION USING ERRCODE='ZX001',MESSAGE='rollback synthetic fixture';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    RAISE NOTICE 'R31: 22 synthetic assertions passed; fixtures rolled back';
  END;
END
$test$;
