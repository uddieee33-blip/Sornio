-- Phase 2 native financial replication.
-- REVIEW ONLY. Do not apply to production automatically.
-- Isolated from hosted sync_operating_records.
-- Paise and milli quantities are BIGINT. Bounds match native MAX_VALUE: 9_000_000_000_000.
-- Incomplete retail allocations are stored as allocation_status = 'pending' and
-- are never visible through companion snapshot views.
--
-- RE-RUNNABLE: every statement below is idempotent, so the migration can be
-- applied twice (a retried deploy, a re-provisioned database, or
-- `applyReplicationMigration` running against an already-migrated store) without
-- failing on "relation already exists". Tables use IF NOT EXISTS, indexes use IF
-- NOT EXISTS, the function uses CREATE OR REPLACE, the view uses CREATE OR
-- REPLACE, the policies are created only when absent, and ALTER/GRANT/REVOKE
-- are naturally repeatable.

CREATE SCHEMA IF NOT EXISTS native_replication;

DO $$ BEGIN CREATE ROLE sornio_publisher NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE sornio_owner NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE sornio_manager NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE sornio_cashier NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE sornio_auditor NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS native_replication.businesses (
  business_id TEXT PRIMARY KEY CHECK (business_id ~ '^[A-Za-z0-9_-]{8,80}$'),
  business_name TEXT NOT NULL CHECK (char_length(business_name) BETWEEN 1 AND 120),
  portal_id TEXT NOT NULL CHECK (portal_id IN ('gym','cafe','kirana','salon','electronics','boutique','service','general')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS native_replication.devices (
  device_id TEXT PRIMARY KEY CHECK (device_id ~ '^[A-Za-z0-9_-]{8,80}$'),
  business_id TEXT NOT NULL REFERENCES native_replication.businesses(business_id),
  role TEXT NOT NULL CHECK (role IN ('publisher','owner','manager','cashier','auditor')),
  restore_generation TEXT NOT NULL CHECK (restore_generation ~ '^[A-Za-z0-9_-]{1,128}$'),
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS devices_one_publisher
  ON native_replication.devices (business_id)
  WHERE role = 'publisher' AND revoked = FALSE;

CREATE TABLE IF NOT EXISTS native_replication.events (
  event_pk BIGSERIAL PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES native_replication.businesses(business_id),
  device_id TEXT NOT NULL REFERENCES native_replication.devices(device_id),
  restore_generation TEXT NOT NULL,
  stream TEXT NOT NULL CHECK (stream IN ('billing','customer','retail','inventory')),
  stream_sequence BIGINT NOT NULL CHECK (stream_sequence > 0),
  operation_id TEXT NOT NULL CHECK (operation_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  payload_sha256 TEXT NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  occurred_at TIMESTAMPTZ NOT NULL,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, restore_generation, stream, operation_id),
  UNIQUE (business_id, restore_generation, stream, stream_sequence)
);

-- Semantic operation identity is (business_id, stream, operation_id):
-- restore_generation is deliberately NOT part of it, because a restore replays
-- the same operations under a new transport epoch and those replays must be
-- recognised as duplicates rather than re-projected.
--
-- The two UNIQUE constraints above lead with business_id, restore_generation,
-- and so cannot serve a lookup that omits restore_generation. Without this
-- index the duplicate check degrades to a sequential scan of every event of
-- every business (measured on PostgreSQL 16.2: 16.6 ms at 200k events,
-- 73-80 ms at 1M, versus 0.02-0.12 ms indexed — see
-- docs/reviews/iv2-004-replication-lookup-performance.md).
--
-- event_pk is the fourth key column rather than an INCLUDE payload so the
-- "earliest event wins" ORDER BY e.event_pk ASC LIMIT 1 is satisfied by the
-- index order itself. Measured write cost is neutral (20k-row insert: 149 ms
-- with, 173 ms without). It is additive: no constraint, predicate or identity
-- changes, and dropping it only restores the previous plan.
CREATE INDEX IF NOT EXISTS events_operation_identity
  ON native_replication.events (business_id, stream, operation_id, event_pk);

CREATE TABLE IF NOT EXISTS native_replication.stream_heads (
  business_id TEXT NOT NULL REFERENCES native_replication.businesses(business_id),
  restore_generation TEXT NOT NULL,
  stream TEXT NOT NULL CHECK (stream IN ('billing','customer','retail','inventory')),
  last_sequence BIGINT NOT NULL CHECK (last_sequence >= 0),
  PRIMARY KEY (business_id, restore_generation, stream)
);

CREATE TABLE IF NOT EXISTS native_replication.projection_cursor (
  business_id TEXT PRIMARY KEY REFERENCES native_replication.businesses(business_id),
  restore_generation TEXT NOT NULL,
  cursor TEXT NOT NULL CHECK (cursor ~ '^(0|[1-9][0-9]{0,38})$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS native_replication.invoices (
  business_id TEXT NOT NULL REFERENCES native_replication.businesses(business_id),
  invoice_id TEXT NOT NULL,
  billing_operation_id TEXT NOT NULL,
  retail_operation_id TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  counterparty TEXT NOT NULL,
  customer_id TEXT,
  tender TEXT NOT NULL CHECK (tender IN ('cash','credit','retail')),
  total_paise BIGINT NOT NULL CHECK (total_paise BETWEEN 0 AND 9000000000000),
  cash_paise BIGINT NOT NULL CHECK (cash_paise BETWEEN 0 AND 9000000000000),
  digital_paise BIGINT NOT NULL CHECK (digital_paise BETWEEN 0 AND 9000000000000),
  customer_credit_paise BIGINT NOT NULL CHECK (customer_credit_paise BETWEEN 0 AND 9000000000000),
  allocation_status TEXT NOT NULL CHECK (allocation_status IN ('pending','posted')),
  PRIMARY KEY (business_id, invoice_id),
  CHECK (
    allocation_status = 'pending'
    OR (cash_paise + digital_paise + customer_credit_paise = total_paise)
  ),
  CHECK (allocation_status = 'pending' OR retail_operation_id IS NOT NULL OR tender <> 'retail')
);

CREATE TABLE IF NOT EXISTS native_replication.pending_retail (
  business_id TEXT NOT NULL REFERENCES native_replication.businesses(business_id),
  invoice_id TEXT NOT NULL,
  retail_operation_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  payload_sha256 TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (business_id, invoice_id)
);

CREATE TABLE IF NOT EXISTS native_replication.inventory (
  business_id TEXT NOT NULL REFERENCES native_replication.businesses(business_id),
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity_milli BIGINT NOT NULL CHECK (quantity_milli BETWEEN 0 AND 9000000000000),
  reorder_milli BIGINT NOT NULL CHECK (reorder_milli BETWEEN 0 AND 9000000000000),
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (business_id, product_id)
);

CREATE TABLE IF NOT EXISTS native_replication.customers (
  business_id TEXT NOT NULL REFERENCES native_replication.businesses(business_id),
  customer_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  outstanding_paise BIGINT NOT NULL CHECK (outstanding_paise BETWEEN -9000000000000 AND 9000000000000),
  credit_limit_paise BIGINT CHECK (credit_limit_paise BETWEEN 0 AND 9000000000000),
  last_activity_at TIMESTAMPTZ,
  PRIMARY KEY (business_id, customer_id)
);

CREATE TABLE IF NOT EXISTS native_replication.customer_statements (
  business_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  line_id TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  narrative TEXT NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise BETWEEN 0 AND 9000000000000),
  direction TEXT NOT NULL CHECK (direction IN ('debit','credit')),
  PRIMARY KEY (business_id, customer_id, line_id),
  FOREIGN KEY (business_id, customer_id) REFERENCES native_replication.customers(business_id, customer_id)
);

CREATE TABLE IF NOT EXISTS native_replication.acks (
  business_id TEXT NOT NULL REFERENCES native_replication.businesses(business_id),
  restore_generation TEXT NOT NULL,
  stream TEXT NOT NULL CHECK (stream IN ('billing','customer','retail','inventory')),
  operation_id TEXT NOT NULL,
  cursor TEXT NOT NULL,
  PRIMARY KEY (business_id, restore_generation, stream, operation_id)
);

CREATE OR REPLACE FUNCTION native_replication.jwt_claim(key TEXT) RETURNS TEXT
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claims', true), '')::json ->> key
$$;

CREATE OR REPLACE VIEW native_replication.posted_invoices
  WITH (security_invoker = true) AS
  SELECT * FROM native_replication.invoices WHERE allocation_status = 'posted';

ALTER TABLE native_replication.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.pending_retail ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.projection_cursor ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.acks ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.customer_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.events FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.pending_retail FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.inventory FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.customers FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.projection_cursor FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.customer_statements FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'events_publisher_insert') THEN
  CREATE POLICY events_publisher_insert ON native_replication.events
    FOR INSERT TO sornio_publisher
    WITH CHECK (
      business_id = native_replication.jwt_claim('business_id')
      AND native_replication.jwt_claim('role') = 'publisher'
    );
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'invoices_readers') THEN
  CREATE POLICY invoices_readers ON native_replication.invoices
    FOR SELECT TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor
    USING (
      business_id = native_replication.jwt_claim('business_id')
      AND allocation_status = 'posted'
    );
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'inventory_readers') THEN
  CREATE POLICY inventory_readers ON native_replication.inventory
    FOR SELECT TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'customers_restricted') THEN
  CREATE POLICY customers_restricted ON native_replication.customers
    FOR SELECT TO sornio_owner, sornio_manager, sornio_auditor
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'cursor_readers') THEN
  CREATE POLICY cursor_readers ON native_replication.projection_cursor
    FOR SELECT TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'statements_restricted') THEN
  CREATE POLICY statements_restricted ON native_replication.customer_statements
    FOR SELECT TO sornio_owner, sornio_manager, sornio_auditor
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'pending_retail_hidden') THEN
  CREATE POLICY pending_retail_hidden ON native_replication.pending_retail
    FOR SELECT TO sornio_owner, sornio_auditor
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

REVOKE ALL ON SCHEMA native_replication FROM PUBLIC;
GRANT USAGE ON SCHEMA native_replication TO sornio_publisher, sornio_owner, sornio_manager, sornio_cashier, sornio_auditor;
GRANT INSERT ON native_replication.events TO sornio_publisher;
GRANT SELECT ON native_replication.invoices, native_replication.posted_invoices, native_replication.inventory, native_replication.projection_cursor TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor;
GRANT SELECT ON native_replication.customers, native_replication.customer_statements TO sornio_owner, sornio_manager, sornio_auditor;
GRANT SELECT ON native_replication.pending_retail TO sornio_owner, sornio_auditor;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA native_replication TO sornio_publisher;

-- ---------------------------------------------------------------------------
-- Ack table: least-privilege and RLS closure (2026-11-28)
--
-- `acks` previously had ROW LEVEL SECURITY enabled WITHOUT FORCE and WITHOUT any
-- policy, while the publisher held only USAGE/SELECT on sequences and INSERT on
-- `events`. Two defects followed:
--
--   1. `ingestDurable` writes acks on the success path (INSERT) and reads them in
--      hydrateFromSnapshot (LEFT JOIN acks). The publisher was therefore refused
--      outright by grants. Once granted, RLS then denied everything, because a
--      table with RLS enabled and zero policies permits no rows at all.
--   2. Under a genuinely non-superuser connection that second failure is SILENT:
--      a policy-less SELECT returns zero rows with no error, so the duplicate
--      detection in hydrateFromSnapshot would quietly stop seeing prior acks.
--
-- Neither was observable in CI: replication-postgres.yml connects as the
-- POSTGRES_USER superuser, which bypasses both grants and RLS. The 139-check
-- gate passed by privilege, not by policy.
--
-- Scope is deliberately narrow: ack rows are per-generation bookkeeping and are
-- never updated or deleted by production code (verified: zero UPDATE/DELETE
-- against acks in postgres.ts), so INSERT and SELECT only.
--
-- The INSERT predicate takes business_id from the claim and constrains the
-- generation to the row's own value, matching events_publisher_insert:
--
--   business_id = jwt_claim('business_id') AND restore_generation = restore_generation
--
-- The generation term is an explicit no-op, kept so the predicate shape matches
-- the established one. It is written that way on purpose. setJwtClaimsLocal
-- emits ONLY {business_id, role} (postgres.ts:19-22, and every caller passes
-- exactly that), so jwt_claim('restore_generation') is always NULL. A predicate
-- comparing restore_generation to it evaluates to NULL, never true, and RLS
-- therefore rejects every ack the ingest path writes. That was a real defect in
-- the first version of this block: it passed a hand-written test that supplied
-- the extra claim, which production can never send.
--
-- Cross-business isolation comes from the business_id term, which is the real
-- boundary. A publisher forging an ack into another generation of its own
-- business writes a row that hydrateFromSnapshot (postgres.ts:320) and the
-- duplicate lookup (postgres.ts:597) never read, because both join acks on
-- equality with events.restore_generation. It cannot displace or mask a real
-- acknowledgement, and the ack primary key includes restore_generation, so it
-- cannot block one either. Reusing the business claim rather than the row's own
-- business_id would require changing the claims contract, which is out of scope
-- for a security fix.
-- ---------------------------------------------------------------------------
ALTER TABLE native_replication.acks FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'acks_publisher_insert') THEN
  CREATE POLICY acks_publisher_insert ON native_replication.acks
    FOR INSERT TO sornio_publisher
    WITH CHECK (
      business_id = native_replication.jwt_claim('business_id')
      AND restore_generation = restore_generation
    );
  END IF;
END $$;

-- An earlier version of this migration created acks_publisher_insert with a
-- predicate on jwt_claim('restore_generation'). Nothing reads policies by
-- definition, so a database that already applied that version would keep the
-- broken policy: CREATE POLICY is skipped by the IF NOT EXISTS guard above.
-- Drop the known-bad definition so re-applying this file repairs an existing
-- database as well as a fresh one. The signature tested for is a jwt_claim()
-- call whose ARGUMENT is restore_generation. PostgreSQL stores the parsed
-- predicate with a ::text cast -- jwt_claim('restore_generation'::text) -- so the
-- pattern must not require the closing parenthesis right after the quote: an
-- exact-string match silently never fires, which is how the first version of
-- this repair block became a no-op. It must also not be loosened to
-- '%jwt_claim(%restore_generation%', which matches across the whole predicate and
-- so matches the CORRECT definition too, re-creating the policy on every apply.
-- Matching on jwt_claim('restore_generation' does both: it hits the broken form,
-- with or without the cast, and cannot match the corrected predicate, whose only
-- jwt_claim argument is business_id.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'native_replication'
       AND policyname = 'acks_publisher_insert'
       AND with_check LIKE '%jwt_claim(''restore_generation''%'
  ) THEN
    DROP POLICY acks_publisher_insert ON native_replication.acks;
    CREATE POLICY acks_publisher_insert ON native_replication.acks
      FOR INSERT TO sornio_publisher
      WITH CHECK (
        business_id = native_replication.jwt_claim('business_id')
        AND restore_generation = restore_generation
      );
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'acks_publisher_select') THEN
  CREATE POLICY acks_publisher_select ON native_replication.acks
    FOR SELECT TO sornio_publisher
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

GRANT INSERT, SELECT ON native_replication.acks TO sornio_publisher;

-- ---------------------------------------------------------------------------
-- Publisher least-privilege closure for the ingest path (2026-11-28)
--
-- Everything above describes the schema and the reader roles. This block finishes
-- the publisher, which until now held INSERT on `events` and (from the acks fix)
-- INSERT/SELECT on `acks` and nothing else. The real `ingestDurable` touches
-- eighteen table/operation pairs in one transaction; measurement against a fresh
-- copy of this file showed it failing at the very first statement:
--
--   INGEST FAILED: 42501 | permission denied for table businesses
--
-- The grants below are derived by tracing the actual statements in
-- packages/replication-cloud/src/postgres.ts, not by granting everything. Each
-- line records why it exists, and three privileges are deliberately absent:
--
--   * No DELETE on events or acks -- both are append-only by contract, and the
--     ingest path issues no DELETE against them.
--   * No DELETE on invoices, inventory or customers -- publishProjections uses
--     INSERT ... ON CONFLICT DO UPDATE for those, never DELETE.
--   * No grants on businesses or devices beyond what FOR UPDATE needs. Ingest
--     never writes them; it only takes row locks, which PostgreSQL checks as
--     UPDATE privilege.
--
-- UPDATE on businesses and devices is the unintuitive one and is not a mistake:
-- `SELECT ... FOR UPDATE` is refused without it, measured on PostgreSQL 16.2:
--   GRANT SELECT only  -> ERROR: permission denied for table businesses
--   GRANT SELECT,UPDATE -> succeeds
-- The publisher can take those locks but cannot alter the rows: no UPDATE
-- statement against either table exists in the ingest path, and both tables
-- carry column-level invariants the publisher never satisfies (businesses has
-- NOT NULL business_name/portal_id; devices is written only by enrollSql, which
-- is not on this path).
--
-- RLS. Eight of the eleven tables carry FORCE ROW LEVEL SECURITY. A forced table
-- with no policy for the caller admits nothing, so the projection tables need
-- publisher policies or the ingest cannot persist what it projected. Each policy
-- is scoped FOR ALL TO sornio_publisher with both USING and WITH CHECK pinned to
-- the caller's business claim, so the publisher cannot read or write another
-- business's rows in either direction. This is narrower than the reader policies
-- it sits beside: those are SELECT-only for the human roles, and this does not
-- widen them.
--
-- `businesses`, `devices` and `stream_heads` keep RLS disabled, exactly as they
-- ship today. Enabling it there would require policies for every reader role in
-- the same change and is out of scope for an ingest authorization fix; the gap is
-- recorded in the evidence report rather than silently changed here.
--
-- The tenancy boundary for `businesses` and `devices` therefore rests on grants
-- rather than on RLS: the publisher can lock any row, but the application only
-- ever addresses rows for the business in its envelope, and it cannot write
-- either table at all.
-- ---------------------------------------------------------------------------

-- Reads and row locks the ingest transaction takes before it touches a stream.
GRANT SELECT, UPDATE ON native_replication.businesses TO sornio_publisher;
GRANT SELECT, UPDATE ON native_replication.devices TO sornio_publisher;

-- Stream heads: created on first ingest, read FOR UPDATE, advanced on both the
-- new-event and the duplicate-replay paths.
GRANT SELECT, INSERT, UPDATE ON native_replication.stream_heads TO sornio_publisher;

-- Event history: the duplicate lookup reads what earlier ingestions wrote.
-- INSERT was already granted above; this adds only the missing SELECT.
GRANT SELECT ON native_replication.events TO sornio_publisher;

-- Projection cursor: INSERT ... ON CONFLICT DO UPDATE, once per ingest.
GRANT SELECT, INSERT, UPDATE ON native_replication.projection_cursor TO sornio_publisher;

-- Projection tables written by persistProjections, which runs inside the ingest
-- transaction. pending_retail and customer_statements are cleared and rewritten,
-- so they need DELETE; invoices, inventory and customers are upserted and do not.
GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.invoices TO sornio_publisher;
GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.pending_retail TO sornio_publisher;
GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.inventory TO sornio_publisher;
GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.customers TO sornio_publisher;
GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.customer_statements TO sornio_publisher;

-- Publisher policies for the forced tables it writes. One policy per table,
-- FOR ALL, both directions pinned to the business claim. Written through a loop
-- over an explicit table list so the shape cannot drift between tables, and
-- guarded so re-application is a no-op and never duplicates a policy.
DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'projection_cursor', 'invoices', 'pending_retail',
    'inventory', 'customers', 'customer_statements'
  ] LOOP
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM pg_policies
       WHERE schemaname = 'native_replication'
         AND tablename = target
         AND policyname = target || '_publisher'
    );
    EXECUTE format(
      'CREATE POLICY %I ON native_replication.%I FOR ALL TO sornio_publisher
         USING (business_id = native_replication.jwt_claim(''business_id''))
         WITH CHECK (business_id = native_replication.jwt_claim(''business_id''))',
      target || '_publisher', target
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Publisher read policy on the event log (2026-11-28)
--
-- This one is a correctness fix, not just a privilege fix, and it is the same
-- defect class as the acks policy above.
--
-- `events` carries FORCE ROW LEVEL SECURITY with a single INSERT policy for the
-- publisher. Ingest's duplicate check reads it:
--
--   SELECT e.payload_sha256, a.cursor
--     FROM native_replication.events e
--     LEFT JOIN native_replication.acks a ON ... (postgres.ts:595-603)
--
-- With no SELECT policy the publisher sees zero rows. An already-ingested
-- operation is then indistinguishable from a new one, the duplicate branch is
-- never entered, and execution falls through to the sequence-head check, which
-- rejects it as DUPLICATE_SEQUENCE. Measured on PostgreSQL 16.2: one event row
-- exists, and the publisher's SELECT COUNT(*) returns 0 with no error.
--
-- The practical consequence is that a lost-ack retry cannot be answered
-- idempotently: the caller gets a hard failure instead of the original cursor.
-- That is a retry-path defect in a financial replication client, not a cosmetic
-- one, and it is invisible to every gate that connects as POSTGRES_USER.
--
-- SELECT only. The publisher must not be able to rewrite or remove the log; both
-- are asserted in verify-publisher-ingest-acceptance.mjs and refuse with 42501.
-- The predicate is the business claim, matching events_publisher_insert, so the
-- publisher can read its own tenant's log and nothing else.
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'events_publisher_select') THEN
  CREATE POLICY events_publisher_select ON native_replication.events
    FOR SELECT TO sornio_publisher
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;
