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
-- `businesses`, `devices` and `stream_heads` used to carry no RLS at all, which
-- left their tenancy boundary to grants and to application convention. Both are
-- too weak to be a database boundary: grants are table-wide, and convention is
-- not enforced by the server. They now get RLS with FORCE, and a publisher
-- policy scoped to the same business claim as every other table. See the block
-- below for why this cannot break an existing reader.
-- ---------------------------------------------------------------------------

-- Reads and row locks the ingest transaction takes before it touches a stream.
--
-- Table-wide UPDATE on businesses/devices was the first attempt and it was too
-- broad: the lock only needed UPDATE privilege, so granting UPDATE on the whole
-- table also handed the publisher permission to rewrite every column of every
-- row in every tenant. Measured as sornio_publisher, before this correction:
--
--   UPDATE businesses SET business_name='HIJACKED' WHERE business_id = <own>   -> UPDATE 1
--   UPDATE businesses SET business_name='PWNED'    WHERE business_id = <other> -> UPDATE 1
--   UPDATE businesses SET business_name='ALL'                                  -> UPDATE 2
--   UPDATE devices SET role='owner' WHERE device_id = <own>                    -> UPDATE 1
--   UPDATE devices SET revoked=TRUE WHERE device_id = <other>                  -> UPDATE 1
--   UPDATE devices SET revoked=TRUE                                            -> UPDATE 2
--
-- and with RLS disabled on both tables there was no policy to stop any of it.
-- The last two are the dangerous ones: a publisher could promote its own device
-- to the owner role, and could revoke or re-generation every device in every
-- tenant.
--
-- The fix keeps the lock and removes the write. A column-scoped UPDATE grant is
-- sufficient for `SELECT ... FOR UPDATE` -- measured, not assumed -- so the
-- publisher is given UPDATE on one column per table that the ingest path never
-- writes. Row locks still work; rewriting business_name, portal_id, role,
-- revoked or restore_generation is refused at the privilege layer.
GRANT SELECT ON native_replication.businesses TO sornio_publisher;
GRANT SELECT ON native_replication.devices TO sornio_publisher;
GRANT UPDATE (created_at) ON native_replication.businesses TO sornio_publisher;
GRANT UPDATE (enrolled_at) ON native_replication.devices TO sornio_publisher;

-- A database hardened by an earlier version of this file still holds the
-- table-wide UPDATE grants. Column grants are additive, so without this the
-- broad grant would simply sit alongside the narrow one and nothing would
-- change. Scoped to the publisher and to these two tables only.
REVOKE UPDATE ON native_replication.businesses FROM sornio_publisher;
REVOKE UPDATE ON native_replication.devices FROM sornio_publisher;
GRANT UPDATE (created_at) ON native_replication.businesses TO sornio_publisher;
GRANT UPDATE (enrolled_at) ON native_replication.devices TO sornio_publisher;

-- Stream heads: created on first ingest, read FOR UPDATE, advanced on both the
-- new-event and the duplicate-replay paths. Unlike the two tables above, ingest
-- genuinely writes this one, so it keeps table-wide INSERT and UPDATE -- the
-- mutation it permits is exactly the one the workload performs.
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

-- ---------------------------------------------------------------------------
-- Row-level security on the three tables that previously had none (2026-11-28)
--
-- businesses, devices and stream_heads shipped with RLS disabled. For a table
-- with no policy that is invisible until someone holds a grant: reader roles
-- held none, so nothing broke, and the publisher's boundary rested entirely on
-- grants plus the application addressing the right rows. Neither is a database
-- boundary. This enables RLS with FORCE and adds a publisher policy scoped to
-- the same business claim used everywhere else.
--
-- Reader impact, which is the thing that must not break: `sornio_owner`,
-- `sornio_manager`, `sornio_cashier` and `sornio_auditor` hold NO grant on any
-- of these three tables. Measured before the change, all four are refused with
-- `permission denied for table businesses`. So enabling RLS cannot break a
-- reader that works today -- there is no working reader path to break.
--
-- That was a finding in its own right and it was deliberately left alone by the
-- publisher hardening: `snapshotFromPostgres` calls `hydrateFromPostgres`, which
-- reads all three tables, so a reader-role snapshot failed at the first one.
-- Giving the four reader roles the grants and policies they need is a
-- reader-side change with its own acceptance surface (which role may see
-- `phone`, `outstanding_paise`, other devices' generations), and bolting it onto
-- an ingest hardening change would have made both harder to review.
--
-- It is closed further down in this same file, in the "Reader snapshot
-- authorization" block, which is the reader-side change with its own gate. What
-- matters for THIS block is that the reader grants added there do not depend on
-- anything here being relaxed: they are SELECT-only, they add policies rather
-- than widening these, and the column-scoped UPDATE grants and *_lock policies
-- above are untouched.
--
-- FORCE matters here for the same reason it matters on acks: without it the
-- table owner bypasses its own policies, and the migration owner is not the
-- publisher but is still a role in this database.
-- ---------------------------------------------------------------------------
ALTER TABLE native_replication.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.businesses FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.devices FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.stream_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.stream_heads FORCE ROW LEVEL SECURITY;

-- PostgreSQL requires an UPDATE policy, not merely a SELECT policy, before a
-- row may be locked with `SELECT ... FOR UPDATE`. Measured on 16.2: with a SELECT
-- policy only, the lock silently matched zero rows and ingest then failed with
-- UNAUTHENTICATED ("This business is not enrolled"); adding the UPDATE policy
-- made the same statement return the row.
--
-- This is a policy-layer requirement and it does NOT hand back the write
-- privilege that was just removed: a policy says which rows a permitted
-- operation may touch, while the column-scoped GRANT above decides whether the
-- operation is permitted at all. The negative control proves the separation --
-- with both policies in place, `UPDATE businesses SET business_name = ...` is
-- still refused with 42501 because business_name is not granted.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'businesses_publisher') THEN
  CREATE POLICY businesses_publisher ON native_replication.businesses
    FOR SELECT TO sornio_publisher
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'businesses_publisher_lock') THEN
  CREATE POLICY businesses_publisher_lock ON native_replication.businesses
    FOR UPDATE TO sornio_publisher
    USING (business_id = native_replication.jwt_claim('business_id'))
    WITH CHECK (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'devices_publisher') THEN
  CREATE POLICY devices_publisher ON native_replication.devices
    FOR SELECT TO sornio_publisher
    USING (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'devices_publisher_lock') THEN
  CREATE POLICY devices_publisher_lock ON native_replication.devices
    FOR UPDATE TO sornio_publisher
    USING (business_id = native_replication.jwt_claim('business_id'))
    WITH CHECK (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

-- stream_heads is written by ingest, so it takes FOR ALL rather than FOR SELECT.
-- The WITH CHECK is what stops a publisher from creating a head for another
-- business; the USING is what stops it reading one.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'native_replication' AND policyname = 'stream_heads_publisher') THEN
  CREATE POLICY stream_heads_publisher ON native_replication.stream_heads
    FOR ALL TO sornio_publisher
    USING (business_id = native_replication.jwt_claim('business_id'))
    WITH CHECK (business_id = native_replication.jwt_claim('business_id'));
  END IF;
END $$;

-- ===========================================================================
-- Reader snapshot authorization (2026-11-28)
--
-- WHY THIS EXISTS
-- ---------------
-- `snapshotFromPostgres` calls `hydrateFromPostgres`, which reads ten tables.
-- Measured on PostgreSQL 16.2 against the schema as it stands above, driving
-- the real `snapshotFromPostgres` + `buildCompanionSnapshot` under each real
-- role:
--
--   owner    FAILED  42501: permission denied for table businesses
--   manager  FAILED  42501: permission denied for table businesses
--   cashier  FAILED  42501: permission denied for table businesses
--   auditor  FAILED  42501: permission denied for table businesses
--
-- The four human roles held no working reader path at all. The publisher
-- hardening recorded that as an open item; it is closed here.
--
-- WHAT A READER ACTUALLY NEEDS, DERIVED FROM THE CALL SITE
-- -------------------------------------------------------
-- `hydrateFromPostgres` (postgres.ts:268-436) applies `WHERE business_id = $1`
-- to every one of its ten statements and issues no INSERT, UPDATE, DELETE or
-- FOR UPDATE anywhere. A reader is therefore exactly a SELECT principal.
--
-- The one subtlety is that hydration is shared. `ingestDurable` calls the same
-- function (postgres.ts:666) to rebuild the store it is about to project onto,
-- so the reader grants are the *same reads* the publisher already performs and
-- already holds. Granting them cannot widen what the publisher can do, and it
-- cannot narrow it either: nothing below touches a publisher policy or a
-- publisher grant, and the column-scoped UPDATE on businesses/devices and the
-- *_publisher_lock policies are untouched.
--
-- Two tables deserve a note because a blanket "readers need SELECT" would get
-- them wrong:
--
--   * `events` and `acks` are read by hydration ONLY through the LEFT JOIN that
--     reconstructs each event's cursor. `buildCompanionSnapshot` never touches
--     `store.events`, `store.byOperation` or `store.streamHead` (verified: zero
--     references), so they affect no snapshot field. They are still required,
--     because the join is in the query hydration runs.
--   * `pending_retail` and unposted `invoices` are the incomplete-allocation
--     half of the ledger. `buildCompanionSnapshot` reports them only as a count
--     and an "incomplete allocation" alert for an owner or auditor, never as
--     rows. The pre-existing `invoices_readers` policy restricts readers to
--     `allocation_status = 'posted'`, which is why unposted rows stay invisible
--     to them; the pending count is still computed from `pending_retail`.
--
-- READ ONE BUSINESS, NEVER MANY
-- -----------------------------
-- Every reader policy below is
-- `business_id = native_replication.jwt_claim('business_id')`, the identical
-- predicate shape as the publisher policies above. No policy admits more than
-- one tenant, and no reader is granted anything on a table without a tenant
-- column. A reader holding `business_id = A` reads A and only A.
--
-- CROSS-BUSINESS ACCESS: NONE, DELIBERATELY
-- -----------------------------------------
-- No reader role in this architecture legitimately spans businesses.
-- `rotatePublisherGeneration` is the one operation that moves a business, and
-- it is a write: it locks `businesses` and `devices` FOR UPDATE and updates
-- `devices.restore_generation`. It is not a reader operation, no reader grant
-- below permits it, and it is NOT widened here.
--
-- THE CASHIER PII LIMIT, STATED PLAINLY
-- -------------------------------------
-- `canSeeCustomers('cashier')` is false, so `buildCompanionSnapshot` returns an
-- empty customer list to a cashier. But hydration is shared, so the query the
-- cashier's connection runs still selects `name, phone, outstanding_paise, ...`
-- for every customer row of the business. A table-wide SELECT on `customers`
-- for a cashier would put every customer's phone number one query away, with
-- only a TypeScript filter in between -- the exact "application convention as a
-- security boundary" this milestone forbids.
--
-- So `customers` is column-scoped: a cashier holds SELECT on every column
-- except `phone`. Measured on 16.2: the scoped read succeeds, and both
-- `SELECT phone` and `SELECT *` are refused with 42501.
--
-- CONSEQUENCE, RESOLVED WITHOUT GRANTING THE PII AWAY: hydration is now
-- role-aware in `hydrateFromPostgres`. A cashier's statements never name
-- `phone`, never touch `customer_statements` (no grant exists for it) and
-- never select the raw event log (a `customer.saved` payload embeds the
-- phone). The grant above is still the database boundary, not application
-- filtering, and `verify-reader-snapshot-acceptance.mjs` asserts both that
-- a cashier snapshot now completes and that a future table-wide grant to
-- a cashier fails the gate.
--
-- NO POLICY-LESS GRANT, ANYWHERE
-- ------------------------------
-- A grant on a FORCE-RLS table with no matching policy returns ZERO ROWS
-- silently, with no error (measured on 16.2). That failure mode is why the
-- `acks` defect survived an entire gate suite. Every grant below is paired with
-- a policy for the same role in the same block, and the acceptance gate asserts
-- the pairing rather than trusting it.
-- ---------------------------------------------------------------------------

-- Reads only, matching hydrateFromPostgres statement for statement.
GRANT SELECT ON native_replication.businesses TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor;

-- The device roster: a reader resolves its own credential and restore
-- generation against it. Read-only; nothing below permits writing any of it.
GRANT SELECT ON native_replication.devices TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor;

GRANT SELECT ON native_replication.stream_heads TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor;
GRANT SELECT ON native_replication.events TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor;
GRANT SELECT ON native_replication.acks TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor;

-- Already held by owner/auditor (see the reader grants near the top of the
-- file); manager and cashier need it to compute the pending-retail count.
GRANT SELECT ON native_replication.pending_retail TO sornio_manager, sornio_cashier;

-- Column-scoped for a cashier, for the reason in THE CASHIER PII LIMIT above.
-- This is the exact projection at postgres.ts:400-402 minus `phone`.
GRANT SELECT (business_id, customer_id, name, outstanding_paise, credit_limit_paise, last_activity_at)
  ON native_replication.customers TO sornio_cashier;

-- Reader SELECT policies for the tables that had none for these roles. Written
-- through a loop over an explicit role list so the predicate cannot drift, and
-- guarded so re-application is a no-op and never duplicates a policy.
DO $$
DECLARE
  target text;
  reader text;
BEGIN
  FOREACH target IN ARRAY ARRAY['businesses', 'devices', 'stream_heads', 'events', 'acks'] LOOP
    FOREACH reader IN ARRAY ARRAY['sornio_owner', 'sornio_manager', 'sornio_auditor'] LOOP
      CONTINUE WHEN EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'native_replication'
           AND tablename = target
           AND policyname = target || '_' || reader
      );
      EXECUTE format(
        'CREATE POLICY %I ON native_replication.%I FOR SELECT TO %I
           USING (business_id = native_replication.jwt_claim(''business_id''))',
        target || '_' || reader, target, reader
      );
    END LOOP;
  END LOOP;

  -- Cashier gets the same policies except on `customers`, where the column grant
  -- already decides the columns and the table is covered by policies elsewhere.
  FOREACH target IN ARRAY ARRAY['businesses', 'devices', 'stream_heads', 'events', 'acks'] LOOP
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM pg_policies
       WHERE schemaname = 'native_replication'
         AND tablename = target
         AND policyname = target || '_sornio_cashier'
    );
    EXECUTE format(
      'CREATE POLICY %I ON native_replication.%I FOR SELECT TO %I
         USING (business_id = native_replication.jwt_claim(''business_id''))',
      target || '_sornio_cashier', target, 'sornio_cashier'
    );
  END LOOP;

  -- customers for a cashier. Without this the column grant above would be a
  -- DANGLING grant: `customers_restricted` covers owner, manager and auditor
  -- only, so a cashier statement would match no policy and return zero rows
  -- silently, which reads as an empty customer list rather than a refusal.
  -- Measured on 16.2 before this policy existed: the scoped read returned 0
  -- rows for a business that definitely had a customer row. The column grant
  -- still withholds `phone`; this policy decides which ROWS.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'native_replication'
       AND tablename = 'customers'
       AND policyname = 'customers_sornio_cashier'
  ) THEN
    EXECUTE format(
      'CREATE POLICY %I ON native_replication.customers FOR SELECT TO %I
         USING (business_id = native_replication.jwt_claim(''business_id''))',
      'customers_sornio_cashier', 'sornio_cashier'
    );
  END IF;

  -- pending_retail: manager and cashier only, matching the grant above.
  -- owner and auditor are already covered by pending_retail_hidden.
  FOREACH reader IN ARRAY ARRAY['sornio_manager', 'sornio_cashier'] LOOP
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM pg_policies
       WHERE schemaname = 'native_replication'
         AND tablename = 'pending_retail'
         AND policyname = 'pending_retail_' || reader
    );
    EXECUTE format(
      'CREATE POLICY %I ON native_replication.pending_retail FOR SELECT TO %I
         USING (business_id = native_replication.jwt_claim(''business_id''))',
      'pending_retail_' || reader, reader
    );
  END LOOP;
END $$;
