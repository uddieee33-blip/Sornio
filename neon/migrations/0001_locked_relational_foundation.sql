-- R31 / Neon staged relational foundation (PostgreSQL 17).
-- Derived from R30.2.1 canonical schema at bf234d4c2e9f32f04b72809269a3c8c7f1e3c5d5.
-- NOT a production migration; run once on a dedicated empty migration branch.
-- Prerequisites: encrypted-in-transit private snapshot import and verified
-- source_snapshot(source_table,source_project,record_count,payload,source_md5,captured_at)
-- and identity_map(legacy_user_id,neon_user_id,source_email_confirmed,re_enrollment_state,mapped_at),
-- both in sornio_migration_private with forced RLS and no public grants.
-- Auth users must already be created through managed Neon Auth without passwords.
-- In the SAME administrator connection outside this transaction, explicitly
-- SET sornio.migration_approved_business_id to the approved tenant UUID.
-- This setting is for batch attribution ONLY. Never use it for authorization.
-- No personal identifiers, snapshots, secrets, or connection URLs belong in Git.
--
-- This intentionally installs only relational DDL/indexes/constraints, an immutable
-- audit trigger, and a locked import. It does not implement application auth or
-- restore arbitrary legacy Supabase SECURITY DEFINER functions / API grants.
-- Every public table has forced RLS and no policy; users cannot read or write it.
-- Do not grant database credentials to browser clients. Do not expose the Data API.
-- Next: verified server-only Neon Auth session adapter, least privilege tenant
-- roles and RLS, R30.2 step-up/audited RPC parity, replication role separation,
-- app and Windows qualification, then separate cutover approval. No paid service.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') THEN RAISE EXCEPTION 'Dedicated empty migration branch required'; END IF;
  IF EXISTS (SELECT 1 FROM sornio_migration_private.source_snapshot WHERE md5(payload)<>source_md5 OR jsonb_array_length(payload::jsonb)<>record_count) THEN RAISE EXCEPTION 'Snapshot checksum/count mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM sornio_migration_private.identity_map WHERE re_enrollment_state<>'pending') THEN RAISE EXCEPTION 'Only pending principals may be imported'; END IF;
  IF NULLIF(current_setting('sornio.migration_approved_business_id',true),'') IS NULL THEN RAISE EXCEPTION 'Explicit tenant attribution required'; END IF;
END $$;

SET LOCAL search_path = public, pg_catalog;

CREATE SCHEMA sornio_identity;

REVOKE ALL ON SCHEMA sornio_identity FROM PUBLIC;

CREATE TABLE sornio_identity.principals (id uuid PRIMARY KEY, re_enrollment_state text NOT NULL DEFAULT 'pending' CHECK (re_enrollment_state IN ('pending','active')));

ALTER TABLE sornio_identity.principals ENABLE ROW LEVEL SECURITY;

ALTER TABLE sornio_identity.principals FORCE ROW LEVEL SECURITY;

REVOKE ALL ON sornio_identity.principals FROM PUBLIC;

INSERT INTO sornio_identity.principals (id) SELECT legacy_user_id FROM sornio_migration_private.identity_map;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE,
  -- Who created this business. Provisioning a tenant is two rows that each
  -- depend on the other (a business needs a member, a member needs a business),
  -- so the insert policy keys off this column instead of the membership table:
  -- see "Increment 10" at the bottom of this file for why that had to change.
  -- The `on_business_created` trigger below then turns this column into the
  -- owner seat in business_members automatically.
  owner_id UUID REFERENCES sornio_identity.principals(id) ON DELETE SET NULL,
  business_type TEXT,
  currency TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  description TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','manager','accountant','staff','viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, user_id)
);

CREATE TABLE IF NOT EXISTS team_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('manager','accountant','staff','viewer')),
  code_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  created_by UUID,
  expires_at TIMESTAMPTZ NOT NULL,
  used_by UUID,
  used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('product','service')),
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  description TEXT,
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  cost_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_rate NUMERIC(6,2) NOT NULL DEFAULT 0,
  opening_stock NUMERIC(12,3) NOT NULL DEFAULT 0,
  current_stock NUMERIC(12,3) NOT NULL DEFAULT 0,
  reorder_level NUMERIC(12,3) NOT NULL DEFAULT 0,
  sku TEXT,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  unit TEXT,
  image_url TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  sale_number TEXT,
  sale_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','partial','unpaid','refunded')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  description TEXT,
  quantity NUMERIC(12,3) NOT NULL DEFAULT 1,
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  cost_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax_rate NUMERIC(6,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name IN ('cash','upi','card','bank_transfer','other')),
  account_label TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  sale_id UUID REFERENCES sales(id) ON DELETE SET NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card','bank_transfer','other')),
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reference TEXT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','pending','failed','reversed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  expense_type TEXT NOT NULL,
  vendor TEXT,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card','bank_transfer','other')),
  expense_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase','sale','adjustment','return','opening')),
  quantity NUMERIC(12,3) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(12,2),
  reference_type TEXT,
  reference_id UUID,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS delta NUMERIC(12,3);

ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS balance_after NUMERIC(12,3);

ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS reference_text TEXT;

ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS unit TEXT;

ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS movement_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_movements_movement_key
  ON inventory_movements (business_id, movement_key) WHERE movement_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_movements_product ON inventory_movements (product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('sale','payment','expense','refund','stock_adjustment','transfer','opening_balance','other')),
  subtype TEXT,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  account_type TEXT NOT NULL CHECK (account_type IN ('cash','bank','upi','card','receivables','payables','revenue','cogs','expense','inventory','equity')),
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  reference_type TEXT,
  reference_id UUID,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  actor_user_id UUID,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_members_business_id ON business_members (business_id);

CREATE INDEX IF NOT EXISTS idx_products_business_id ON products (business_id);

CREATE INDEX IF NOT EXISTS idx_sales_business_id ON sales (business_id);

CREATE INDEX IF NOT EXISTS idx_payments_business_id ON payments (business_id);

CREATE INDEX IF NOT EXISTS idx_expenses_business_id ON expenses (business_id);

CREATE INDEX IF NOT EXISTS idx_transactions_business_id ON transactions (business_id);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_business_id ON inventory_movements (business_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_business_id ON audit_logs (business_id);

CREATE INDEX IF NOT EXISTS idx_team_invites_business_id ON team_invites (business_id);

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;

ALTER TABLE business_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE team_invites ENABLE ROW LEVEL SECURITY;

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;

ALTER TABLE products ENABLE ROW LEVEL SECURITY;

ALTER TABLE sales ENABLE ROW LEVEL SECURITY;

ALTER TABLE sale_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE payment_methods ENABLE ROW LEVEL SECURITY;

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;

ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS business_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  receipt_mode TEXT NOT NULL DEFAULT 'both' CHECK (receipt_mode IN ('digital','physical','both')),
  send_sms_reminders BOOLEAN NOT NULL DEFAULT TRUE,
  send_whatsapp_reminders BOOLEAN NOT NULL DEFAULT TRUE,
  auto_generate_invoice_number BOOLEAN NOT NULL DEFAULT TRUE,
  tax_rate NUMERIC(6,2) NOT NULL DEFAULT 0,
  allow_memberships BOOLEAN NOT NULL DEFAULT TRUE,
  allow_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  allow_appointments BOOLEAN NOT NULL DEFAULT FALSE,
  allow_digital_receipts BOOLEAN NOT NULL DEFAULT TRUE,
  allow_physical_receipts BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  invoice_number TEXT,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Cash','UPI','Card','Bank Transfer','Other')),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('paid','pending','partial','failed')),
  receipt_mode TEXT NOT NULL DEFAULT 'both' CHECK (receipt_mode IN ('digital','physical','both')),
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  due_date TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT,
  quantity NUMERIC(12,3) NOT NULL DEFAULT 1,
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Cash','UPI','Card','Bank Transfer','Other')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('paid','pending','partial','failed')),
  gateway TEXT NOT NULL DEFAULT 'Manual' CHECK (gateway IN ('Razorpay','UPI','Cash','Manual')),
  payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS membership_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('monthly','quarterly','half_yearly','annual')),
  duration_months INTEGER NOT NULL DEFAULT 1,
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  preferred_channel TEXT NOT NULL DEFAULT 'both' CHECK (preferred_channel IN ('sms','whatsapp','both')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS membership_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES membership_plans(id) ON DELETE RESTRICT,
  start_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expiry_date TIMESTAMPTZ NOT NULL,
  auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expiring_soon','expired','paused')),
  reminder_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reminder_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'both' CHECK (channel IN ('sms','whatsapp','both')),
  message TEXT NOT NULL,
  days_before_expiry INTEGER NOT NULL DEFAULT 3,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('trend','warning','opportunity','growth')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  metric NUMERIC(14,2) NOT NULL DEFAULT 0,
  metric_label TEXT,
  actionable BOOLEAN NOT NULL DEFAULT FALSE,
  action TEXT,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_tips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('membership','revenue','customers','inventory','growth')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  implementation TEXT,
  expected_impact TEXT,
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  estimated_time TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_business_id ON invoices (business_id);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON invoice_items (invoice_id);

CREATE INDEX IF NOT EXISTS idx_payment_records_business_id ON payment_records (business_id);

CREATE INDEX IF NOT EXISTS idx_membership_plans_business_id ON membership_plans (business_id);

CREATE INDEX IF NOT EXISTS idx_members_business_id ON members (business_id);

CREATE INDEX IF NOT EXISTS idx_membership_subscriptions_business_id ON membership_subscriptions (business_id);

CREATE INDEX IF NOT EXISTS idx_membership_subscriptions_expiry ON membership_subscriptions (business_id, expiry_date);

CREATE INDEX IF NOT EXISTS idx_reminder_templates_business_id ON reminder_templates (business_id);

CREATE INDEX IF NOT EXISTS idx_insights_business_id ON insights (business_id);

CREATE INDEX IF NOT EXISTS idx_ai_tips_business_id ON ai_tips (business_id);

ALTER TABLE business_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;

ALTER TABLE invoice_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE payment_records ENABLE ROW LEVEL SECURITY;

ALTER TABLE membership_plans ENABLE ROW LEVEL SECURITY;

ALTER TABLE members ENABLE ROW LEVEL SECURITY;

ALTER TABLE membership_subscriptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE reminder_templates ENABLE ROW LEVEL SECURITY;

ALTER TABLE insights ENABLE ROW LEVEL SECURITY;

ALTER TABLE ai_tips ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS marketing_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('Social Media','Google Ads','Print','Radio','Events','Referrals','Other')),
  spend NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketing_campaigns_business_id ON marketing_campaigns (business_id);

ALTER TABLE marketing_campaigns ENABLE ROW LEVEL SECURITY;

ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode TEXT;

ALTER TABLE products ADD COLUMN IF NOT EXISTS internal_code TEXT;

ALTER TABLE products ADD COLUMN IF NOT EXISTS loose_mode TEXT CHECK (loose_mode IN ('none','weight','price'));

ALTER TABLE products ADD COLUMN IF NOT EXISTS scale_number INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_barcode_unique
  ON products (business_id, UPPER(barcode)) WHERE barcode IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_internal_code_unique
  ON products (business_id, UPPER(internal_code)) WHERE internal_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS scan_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  symbology TEXT,
  source TEXT NOT NULL CHECK (source IN ('wedge','camera','manual','import')),
  context TEXT NOT NULL CHECK (context IN ('counter','inward','catalog','label','link')),
  outcome TEXT NOT NULL CHECK (outcome IN ('matched','ambiguous','unmatched','invalid')),
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT,
  quantity NUMERIC(12,3),
  scanned_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS biometric_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  -- The authenticator's credential id (base64url). Not a biometric template:
  -- the sensor keeps the finger, this row only remembers which member it was.
  credential_id TEXT NOT NULL,
  attachment TEXT NOT NULL DEFAULT 'platform' CHECK (attachment IN ('platform')),
  label TEXT,
  use_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, credential_id)
);

CREATE INDEX IF NOT EXISTS idx_scan_events_business_id ON scan_events (business_id);

CREATE INDEX IF NOT EXISTS idx_scan_events_code ON scan_events (business_id, code);

CREATE INDEX IF NOT EXISTS idx_biometric_credentials_business_id ON biometric_credentials (business_id);

CREATE INDEX IF NOT EXISTS idx_biometric_credentials_member_id ON biometric_credentials (member_id);

ALTER TABLE scan_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE biometric_credentials ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS platform_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('trial','starter','growth','scale')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- NULL renews_at means "no period" (the free plan, or an unused trial).
  renews_at TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  trial_used_at TIMESTAMPTZ,
  price_locked_until TIMESTAMPTZ,
  activated_by TEXT NOT NULL DEFAULT 'self' CHECK (activated_by IN ('self','activation-code','provider')),
  -- The payment this plan came from (UPI txn id, bank UTR, receipt number).
  reference TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One live plan per business: a second row would be a second truth.
  UNIQUE (business_id)
);

CREATE TABLE IF NOT EXISTS platform_payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('growth','scale')),
  interval TEXT NOT NULL CHECK (interval IN ('month','quarter','year')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  -- Quoted by the owner in the UPI note; unique so one payment maps to one plan.
  reference TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','paid','cancelled')),
  requested_by UUID REFERENCES sornio_identity.principals(id) ON DELETE SET NULL,
  note TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ,
  UNIQUE (reference)
);

CREATE INDEX IF NOT EXISTS idx_platform_subscriptions_business_id ON platform_subscriptions (business_id);

CREATE INDEX IF NOT EXISTS idx_platform_subscriptions_renews_at ON platform_subscriptions (renews_at);

CREATE INDEX IF NOT EXISTS idx_platform_payment_requests_business_id ON platform_payment_requests (business_id);

CREATE INDEX IF NOT EXISTS idx_platform_payment_requests_status ON platform_payment_requests (status);

ALTER TABLE platform_subscriptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE platform_payment_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES sornio_identity.principals(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_businesses_owner_id ON businesses (owner_id);

CREATE TABLE IF NOT EXISTS owner_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- UNIQUE, not just indexed: a business has exactly one owner profile, and a
  -- second row would be a second answer to "what is this shop called".
  business_id UUID NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  -- The owner these details belong to. Kept so a transferred business does not
  -- silently keep answering to somebody who left.
  user_id UUID NOT NULL REFERENCES sornio_identity.principals(id) ON DELETE CASCADE,

  owner_name TEXT NOT NULL DEFAULT '',
  owner_phone TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  -- Supplier GSTIN, optional for unregistered businesses; format checked at DB boundary.
  gstin TEXT NOT NULL DEFAULT '' CHECK (gstin = '' OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$'),
  business_name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  template_id TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',

  -- The collection UPI id the QR is derived from, and the bank display details
  -- printed beside it on a receipt. Never credentials.
  upi_id TEXT,
  bank JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Derived from the fields above on every write (see `isSetupComplete` in
  -- `lib/sync/profile.ts`) so a row cannot claim to be finished setup while
  -- missing the UPI id every collection QR needs.
  setup_complete BOOLEAN NOT NULL DEFAULT FALSE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- The editing device's clock, not the server's: two devices compare this to
  -- decide whose copy is newer, and only their own clocks share a meaning.
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_profiles_business_id ON owner_profiles (business_id);

CREATE INDEX IF NOT EXISTS idx_owner_profiles_user_id ON owner_profiles (user_id);

ALTER TABLE owner_profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS items JSONB;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS bank_details JSONB;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS operating_sync_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS sync_generation BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS operating_records (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('products','transactions','customers','plans','members','subscriptions','reminderTemplates','invoices','paymentRecords','checkIns','scanEvents','biometricCredentials','appointments','stockMovements','audit','campaigns','settings')),
  record_id TEXT NOT NULL CHECK (length(record_id) BETWEEN 1 AND 160),
  data JSONB NOT NULL CHECK (jsonb_typeof(data)='object'),
  revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by UUID REFERENCES sornio_identity.principals(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (business_id,kind,record_id)
);

ALTER TABLE operating_records ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE,
  -- Who created this business. Provisioning a tenant is two rows that each
  -- depend on the other (a business needs a member, a member needs a business),
  -- so the insert policy keys off this column instead of the membership table:
  -- see "Increment 10" at the bottom of this file for why that had to change.
  -- The `on_business_created` trigger below then turns this column into the
  -- owner seat in business_members automatically.
  owner_id UUID REFERENCES sornio_identity.principals(id) ON DELETE SET NULL,
  business_type TEXT,
  currency TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  description TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','manager','accountant','staff','viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, user_id)
);

CREATE TABLE IF NOT EXISTS owner_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- UNIQUE, not just indexed: a business has exactly one owner profile, and a
  -- second row would be a second answer to "what is this shop called".
  business_id UUID NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  -- The owner these details belong to. Kept so a transferred business does not
  -- silently keep answering to somebody who left.
  user_id UUID NOT NULL REFERENCES sornio_identity.principals(id) ON DELETE CASCADE,

  owner_name TEXT NOT NULL DEFAULT '',
  owner_phone TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  business_name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  template_id TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',

  -- The collection UPI id the QR is derived from, and the bank display details
  -- printed beside it on a receipt. Never credentials.
  upi_id TEXT,
  bank JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Derived from the fields above on every write (see `isSetupComplete` in
  -- `lib/sync/profile.ts`) so a row cannot claim to be finished setup while
  -- missing the UPI id every collection QR needs.
  setup_complete BOOLEAN NOT NULL DEFAULT FALSE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- The editing device's clock, not the server's: two devices compare this to
  -- decide whose copy is newer, and only their own clocks share a meaning.
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;

ALTER TABLE business_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE owner_profiles ENABLE ROW LEVEL SECURITY;

CREATE TABLE business_plan_records (
 business_id UUID PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
 record JSONB NOT NULL CHECK(jsonb_typeof(record)='object'),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE plan_activation_keys (
 code_hash TEXT PRIMARY KEY CHECK(code_hash ~ '^[a-f0-9]{64}$'),
 business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
 plan_id TEXT NOT NULL CHECK(plan_id IN ('growth','scale')),
 months INTEGER NOT NULL CHECK(months BETWEEN 1 AND 36),
 payment_reference TEXT NOT NULL UNIQUE CHECK(length(payment_reference) BETWEEN 2 AND 80),
 expires_at TIMESTAMPTZ NOT NULL,
 redeemed_at TIMESTAMPTZ,
 redeemed_by UUID REFERENCES sornio_identity.principals(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE business_plan_records ENABLE ROW LEVEL SECURITY;

ALTER TABLE plan_activation_keys ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.owner_profiles
  ADD COLUMN IF NOT EXISTS gstin TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.owner_profiles'::regclass
      AND conname = 'owner_profiles_gstin_format'
  ) THEN
    ALTER TABLE public.owner_profiles
      ADD CONSTRAINT owner_profiles_gstin_format
      CHECK (gstin = '' OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.team_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('manager','accountant','staff','viewer')),
  code_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  created_by UUID,
  expires_at TIMESTAMPTZ NOT NULL,
  used_by UUID,
  used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_invites_business_id ON public.team_invites(business_id);

ALTER TABLE public.team_invites ENABLE ROW LEVEL SECURITY;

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

ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.businesses FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.businesses FROM PUBLIC;

ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.business_members FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.business_members FROM PUBLIC;

ALTER TABLE public.team_invites ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.team_invites FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.team_invites FROM PUBLIC;

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.customers FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.customers FROM PUBLIC;

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.suppliers FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.suppliers FROM PUBLIC;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.categories FROM PUBLIC;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.products FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.products FROM PUBLIC;

ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sales FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.sales FROM PUBLIC;

ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.sale_items FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.sale_items FROM PUBLIC;

ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payment_methods FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.payment_methods FROM PUBLIC;

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payments FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.payments FROM PUBLIC;

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.expenses FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.expenses FROM PUBLIC;

ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.inventory_movements FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.inventory_movements FROM PUBLIC;

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.transactions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.transactions FROM PUBLIC;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.audit_logs FROM PUBLIC;

ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.business_settings FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.business_settings FROM PUBLIC;

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.invoices FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.invoices FROM PUBLIC;

ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.invoice_items FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.invoice_items FROM PUBLIC;

ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payment_records FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.payment_records FROM PUBLIC;

ALTER TABLE public.membership_plans ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.membership_plans FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.membership_plans FROM PUBLIC;

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.members FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.members FROM PUBLIC;

ALTER TABLE public.membership_subscriptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.membership_subscriptions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.membership_subscriptions FROM PUBLIC;

ALTER TABLE public.reminder_templates ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.reminder_templates FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.reminder_templates FROM PUBLIC;

ALTER TABLE public.insights ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.insights FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.insights FROM PUBLIC;

ALTER TABLE public.ai_tips ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_tips FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.ai_tips FROM PUBLIC;

ALTER TABLE public.marketing_campaigns ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.marketing_campaigns FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.marketing_campaigns FROM PUBLIC;

ALTER TABLE public.scan_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.scan_events FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.scan_events FROM PUBLIC;

ALTER TABLE public.biometric_credentials ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.biometric_credentials FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.biometric_credentials FROM PUBLIC;

ALTER TABLE public.platform_subscriptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.platform_subscriptions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_subscriptions FROM PUBLIC;

ALTER TABLE public.platform_payment_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.platform_payment_requests FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_payment_requests FROM PUBLIC;

ALTER TABLE public.owner_profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.owner_profiles FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.owner_profiles FROM PUBLIC;

ALTER TABLE public.operating_records ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.operating_records FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.operating_records FROM PUBLIC;

ALTER TABLE public.business_plan_records ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.business_plan_records FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.business_plan_records FROM PUBLIC;

ALTER TABLE public.plan_activation_keys ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.plan_activation_keys FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.plan_activation_keys FROM PUBLIC;

ALTER TABLE public.business_members ADD CONSTRAINT business_members_principal_fkey FOREIGN KEY (user_id) REFERENCES sornio_identity.principals(id);

CREATE TABLE public.legacy_shop_settings (business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE RESTRICT, source_id boolean NOT NULL UNIQUE, shop_name text, address text, phone text, gstin text, updated_at timestamptz);

ALTER TABLE public.legacy_shop_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.legacy_shop_settings FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.legacy_shop_settings FROM PUBLIC;

CREATE TABLE sornio_migration_private.tenant_attribution (source_table text PRIMARY KEY, business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT);

ALTER TABLE sornio_migration_private.tenant_attribution ENABLE ROW LEVEL SECURITY;

ALTER TABLE sornio_migration_private.tenant_attribution FORCE ROW LEVEL SECURITY;

REVOKE ALL ON sornio_migration_private.tenant_attribution FROM PUBLIC;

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

CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_logs_reject_mutation();

REVOKE ALL ON FUNCTION public.audit_logs_reject_mutation() FROM PUBLIC;

SET LOCAL search_path = public, pg_catalog;

INSERT INTO public.businesses (id,name,slug,status,is_demo,currency,owner_id,timezone,created_at,updated_at,description,business_type) SELECT id,name,slug,status,is_demo,currency,owner_id,timezone,created_at,updated_at,description,business_type FROM jsonb_populate_recordset(NULL::public.businesses,(SELECT payload::jsonb FROM sornio_migration_private.source_snapshot WHERE source_table='public.businesses'));

INSERT INTO public.business_members (id,role,user_id,created_at,updated_at,business_id) SELECT id,role,user_id,created_at,updated_at,business_id FROM jsonb_populate_recordset(NULL::public.business_members,(SELECT payload::jsonb FROM sornio_migration_private.source_snapshot WHERE source_table='public.business_members'));

INSERT INTO public.owner_profiles (id,bank,upi_id,user_id,currency,timezone,created_at,owner_name,updated_at,business_id,description,owner_email,owner_phone,template_id,business_name,setup_complete) SELECT id,bank,upi_id,user_id,currency,timezone,created_at,owner_name,updated_at,business_id,description,owner_email,owner_phone,template_id,business_name,setup_complete FROM jsonb_populate_recordset(NULL::public.owner_profiles,(SELECT payload::jsonb FROM sornio_migration_private.source_snapshot WHERE source_table='public.owner_profiles'));

INSERT INTO public.business_plan_records (record,updated_at,business_id) SELECT record,updated_at,business_id FROM jsonb_populate_recordset(NULL::public.business_plan_records,(SELECT payload::jsonb FROM sornio_migration_private.source_snapshot WHERE source_table='public.business_plan_records'));

INSERT INTO sornio_migration_private.tenant_attribution (source_table,business_id) SELECT v.source_table, p.business_id FROM public.owner_profiles p CROSS JOIN (VALUES ('public.products'),('public.shop_settings')) v(source_table) JOIN public.businesses b ON b.id=p.business_id AND b.owner_id=p.user_id WHERE b.id=NULLIF(current_setting('sornio.migration_approved_business_id',true),'')::uuid;

DO $$ BEGIN IF (SELECT count(*) FROM sornio_migration_private.tenant_attribution) <> 2 THEN RAISE EXCEPTION 'tenant attribution missing or ambiguous'; END IF; END $$;

INSERT INTO public.categories (business_id,name) SELECT DISTINCT a.business_id,p.category FROM jsonb_to_recordset((SELECT payload::jsonb FROM sornio_migration_private.source_snapshot WHERE source_table='public.products')) AS p(category text) CROSS JOIN sornio_migration_private.tenant_attribution a WHERE a.source_table='public.products' AND p.category IS NOT NULL AND p.category<>'';

INSERT INTO public.products (id,business_id,name,item_type,category_id,description,selling_price,cost_price,opening_stock,current_stock,reorder_level,active,created_at,updated_at) SELECT p.id,a.business_id,p.name_en,'product',c.id,p.name_pa,p.price,p.cost,p.stock,p.stock,p.reorder_level,p.active,p.created_at,p.created_at FROM jsonb_to_recordset((SELECT payload::jsonb FROM sornio_migration_private.source_snapshot WHERE source_table='public.products')) AS p(id uuid,name_en text,name_pa text,price numeric,cost numeric,stock numeric,reorder_level numeric,active boolean,created_at timestamptz,category text) JOIN sornio_migration_private.tenant_attribution a ON a.source_table='public.products' LEFT JOIN public.categories c ON c.business_id=a.business_id AND c.name=p.category;

INSERT INTO public.legacy_shop_settings (business_id,source_id,shop_name,address,phone,gstin,updated_at) SELECT a.business_id,p.id,p.shop_name,p.address,p.phone,p.gstin,p.updated_at FROM jsonb_to_recordset((SELECT payload::jsonb FROM sornio_migration_private.source_snapshot WHERE source_table='public.shop_settings')) AS p(id boolean,shop_name text,address text,phone text,gstin text,updated_at timestamptz) JOIN sornio_migration_private.tenant_attribution a ON a.source_table='public.shop_settings';

INSERT INTO operating_records(business_id,kind,record_id,data)
SELECT p.business_id,'products',p.id::text,jsonb_build_object('id',p.id::text,'name',p.name,'category',COALESCE(c.name,p.description,'General'),'itemType',p.item_type,'sellingPrice',p.selling_price,'cost',p.cost_price,'stock',0,'reorderLevel',p.reorder_level,'status',CASE WHEN p.active THEN 'Active' ELSE 'Inactive' END,'taxRate',p.tax_rate,'description',p.description,'sku',p.sku,'unit',p.unit,'barcode',p.barcode,'internalCode',p.internal_code,'looseMode',p.loose_mode,'scaleNumber',p.scale_number)
FROM products p LEFT JOIN categories c ON c.id=p.category_id AND c.business_id=p.business_id
ON CONFLICT DO NOTHING;

INSERT INTO operating_records(business_id,kind,record_id,data)
SELECT p.business_id,'stockMovements','legacy-opening-'||p.id,jsonb_build_object('id','legacy-opening-'||p.id,'productId',p.id::text,'productName',p.name,'at',NOW(),'reason','opening','delta',p.current_stock,'balance',p.current_stock,'note','Opening stock migrated from the previous cloud store')
FROM products p WHERE p.item_type='product' AND p.current_stock<>0 AND NOT EXISTS(SELECT 1 FROM inventory_movements m WHERE m.business_id=p.business_id AND m.product_id=p.id) ON CONFLICT DO NOTHING;

DO $$ DECLARE t text; expected bigint; actual bigint; BEGIN
  FOREACH t IN ARRAY ARRAY['businesses','business_members','owner_profiles','business_plan_records','products','legacy_shop_settings'] LOOP
    SELECT record_count INTO STRICT expected FROM sornio_migration_private.source_snapshot WHERE source_table=CASE WHEN t='legacy_shop_settings' THEN 'public.shop_settings' ELSE 'public.'||t END;
    EXECUTE format('SELECT count(*) FROM public.%I',t) INTO actual;
    IF actual<>expected THEN RAISE EXCEPTION 'Import count mismatch for %',t; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM public.products p WHERE NOT EXISTS(SELECT 1 FROM sornio_migration_private.tenant_attribution a WHERE a.source_table='public.products' AND a.business_id=p.business_id)) THEN RAISE EXCEPTION 'product tenant mismatch'; END IF;
END $$;

COMMIT;
