-- Forward-compatible RLS hardening for native financial replication (R24).
--
-- The base migration 20261103000000_native_financial_replication.sql was already
-- applied to provisioned databases before companion reader policies existed for
-- businesses / devices / stream_heads and before events / acks were readable by
-- the owner / manager / auditor roles. Editing that already-applied migration in
-- place would never reach those databases (the migration runner skips it), so the
-- hardening ships as this forward migration instead.
--
-- It is idempotent: safe on a fresh installation that just ran the base, and on an
-- upgrade of a previously provisioned database. Tenant isolation is preserved
-- (every reader policy is scoped to the JWT business_id claim) and the legitimate
-- publisher INSERT path is untouched.
-- REVIEW ONLY. Do not apply to production automatically.

-- Enable and force row level security on the tenant-scoped tables the original
-- base left open, and force it on acks (which already had ENABLE).
ALTER TABLE native_replication.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.stream_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_replication.businesses FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.devices FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.stream_heads FORCE ROW LEVEL SECURITY;
ALTER TABLE native_replication.acks FORCE ROW LEVEL SECURITY;

-- Reader policies scoped to the JWT business_id claim. DROP ... IF EXISTS keeps
-- the migration idempotent whether or not a prior hardening attempt ran.
DROP POLICY IF EXISTS businesses_readers ON native_replication.businesses;
CREATE POLICY businesses_readers ON native_replication.businesses
  FOR SELECT TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor
  USING (business_id = native_replication.jwt_claim('business_id'));

DROP POLICY IF EXISTS devices_readers ON native_replication.devices;
CREATE POLICY devices_readers ON native_replication.devices
  FOR SELECT TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor
  USING (business_id = native_replication.jwt_claim('business_id'));

DROP POLICY IF EXISTS stream_heads_readers ON native_replication.stream_heads;
CREATE POLICY stream_heads_readers ON native_replication.stream_heads
  FOR SELECT TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor
  USING (business_id = native_replication.jwt_claim('business_id'));

DROP POLICY IF EXISTS events_readers ON native_replication.events;
CREATE POLICY events_readers ON native_replication.events
  FOR SELECT TO sornio_owner, sornio_manager, sornio_auditor
  USING (business_id = native_replication.jwt_claim('business_id'));

DROP POLICY IF EXISTS acks_readers ON native_replication.acks;
CREATE POLICY acks_readers ON native_replication.acks
  FOR SELECT TO sornio_owner, sornio_manager, sornio_auditor
  USING (business_id = native_replication.jwt_claim('business_id'));

-- Companion read grants. GRANT is additive, so re-granting the base privileges is
-- harmless; the new tables (businesses / devices / stream_heads / events / acks)
-- become readable while the cashier still never receives the customer ledger.
GRANT SELECT ON native_replication.businesses, native_replication.devices, native_replication.stream_heads, native_replication.invoices, native_replication.posted_invoices, native_replication.inventory, native_replication.projection_cursor TO sornio_owner, sornio_manager, sornio_cashier, sornio_auditor;
GRANT SELECT ON native_replication.events, native_replication.acks, native_replication.customers, native_replication.customer_statements TO sornio_owner, sornio_manager, sornio_auditor;
