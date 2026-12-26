-- 0010_customer_tenant_lookup_index.sql
-- R34.8 (Performance, Scalability & Resource Efficiency), evidence-based.
--
-- Finding: public.customers was the only tenant-scoped foundation table
-- without a business_id-leading index (0001 gave products, invoices,
-- payments, sales, inventory_movements and audit_logs one). A tenant-scoped
-- customer lookup by phone therefore seq-scanned the WHOLE table, so its
-- cost grew with every other tenant's customers, not with the caller's.
-- Measured on disposable local PostgreSQL 16.2 (112,200 customers incl. a
-- 100,000-row filler tenant): tenant+phone lookup 6.11ms median seq scan
-- -> 0.24ms with this index (~25x); EXPLAIN: Seq Scan -> Index Scan.
--
-- Additive and idempotent only: no table, column, policy or grant changes.
-- Matches the tenant-index convention already used throughout 0001.
-- Apply after 0009. Safe on an empty or small table; on a large existing
-- customers table, prefer building concurrently outside a transaction.

CREATE INDEX IF NOT EXISTS idx_customers_business_phone
  ON public.customers (business_id, phone);
