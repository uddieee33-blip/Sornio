CREATE TABLE local_shop_profile (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    retail_category TEXT NOT NULL DEFAULT 'general' CHECK (
        retail_category IN (
            'kirana_grocery',
            'pharmacy_chemist',
            'electronics_mobile',
            'apparel_footwear',
            'hardware_electrical',
            'stationery_books',
            'cosmetics_general',
            'general'
        )
    ),
    owner_phone TEXT NOT NULL DEFAULT '',
    owner_email TEXT NOT NULL DEFAULT '',
    address_line TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    state_name TEXT NOT NULL DEFAULT '',
    state_code TEXT NOT NULL DEFAULT '',
    postal_code TEXT NOT NULL DEFAULT '',
    gst_registered INTEGER NOT NULL DEFAULT 0 CHECK (gst_registered IN (0, 1)),
    gstin TEXT NOT NULL DEFAULT '',
    currency_code TEXT NOT NULL DEFAULT 'INR' CHECK (currency_code = 'INR'),
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata' CHECK (timezone = 'Asia/Kolkata'),
    default_tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (default_tax_bps BETWEEN 0 AND 2800),
    onboarding_step TEXT NOT NULL DEFAULT 'shop_profile' CHECK (
        onboarding_step IN (
            'shop_profile',
            'staff_setup',
            'workstation_printer',
            'backup_safety',
            'catalog_ready',
            'completed'
        )
    ),
    onboarding_completed INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0, 1)),
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (gst_registered = 0 OR length(gstin) = 15)
);
INSERT INTO local_shop_profile (singleton) VALUES (1);
CREATE TRIGGER local_shop_profile_no_delete BEFORE DELETE ON local_shop_profile
    BEGIN SELECT RAISE(ABORT, 'Shop profile singleton must be retained'); END;

CREATE TABLE local_product_details (
    product_id TEXT PRIMARY KEY NOT NULL REFERENCES local_products(id),
    category TEXT NOT NULL DEFAULT '',
    purchase_price_paise INTEGER CHECK (
        purchase_price_paise IS NULL
        OR (typeof(purchase_price_paise) = 'integer' AND purchase_price_paise BETWEEN 0 AND 9000000000000)
    ),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX local_product_details_category ON local_product_details(category COLLATE NOCASE, product_id);
CREATE TRIGGER local_product_details_no_delete BEFORE DELETE ON local_product_details
    BEGIN SELECT RAISE(ABORT, 'Product catalog details must be retained'); END;

CREATE TABLE local_catalog_imports (
    operation_id TEXT PRIMARY KEY NOT NULL,
    actor_id TEXT REFERENCES local_principals(id),
    item_count INTEGER NOT NULL CHECK (item_count BETWEEN 1 AND 2000),
    request TEXT NOT NULL,
    result TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TRIGGER local_catalog_imports_no_update BEFORE UPDATE ON local_catalog_imports
    BEGIN SELECT RAISE(ABORT, 'Catalog import history is append only'); END;
CREATE TRIGGER local_catalog_imports_no_delete BEFORE DELETE ON local_catalog_imports
    BEGIN SELECT RAISE(ABORT, 'Catalog import history is append only'); END;

CREATE TABLE local_backup_config (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    destination_dir TEXT NOT NULL DEFAULT '',
    reminder_frequency TEXT NOT NULL DEFAULT 'daily' CHECK (
        reminder_frequency IN ('daily', 'shift_close', 'weekly', 'manual')
    ),
    last_backup_at TEXT,
    last_backup_path TEXT NOT NULL DEFAULT '',
    last_backup_id TEXT NOT NULL DEFAULT '',
    last_backup_sha256 TEXT NOT NULL DEFAULT '',
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO local_backup_config (singleton) VALUES (1);
CREATE TRIGGER local_backup_config_no_delete BEFORE DELETE ON local_backup_config
    BEGIN SELECT RAISE(ABORT, 'Backup configuration singleton must be retained'); END;

CREATE TABLE local_cash_adjustments (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    actor_id TEXT NOT NULL REFERENCES local_principals(id),
    day TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('expense_out', 'cash_in')),
    category TEXT NOT NULL CHECK (
        category IN ('petty_expense', 'supplier_cash', 'transport', 'change_added', 'other')
    ),
    amount_paise INTEGER NOT NULL CHECK (
        typeof(amount_paise) = 'integer' AND amount_paise BETWEEN 1 AND 9000000000000
    ),
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX local_cash_adjustments_day_actor ON local_cash_adjustments(day, actor_id, sequence);
CREATE TRIGGER local_cash_adjustments_no_update BEFORE UPDATE ON local_cash_adjustments
    BEGIN SELECT RAISE(ABORT, 'Cash drawer adjustment history is append only'); END;
CREATE TRIGGER local_cash_adjustments_no_delete BEFORE DELETE ON local_cash_adjustments
    BEGIN SELECT RAISE(ABORT, 'Cash drawer adjustment history is append only'); END;

CREATE TABLE local_cash_adjustment_journal (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL REFERENCES local_cash_adjustments(id),
    account TEXT NOT NULL CHECK (account IN ('cash', 'operating_expense', 'cash_inflow_clearing')),
    amount_paise INTEGER NOT NULL CHECK (
        typeof(amount_paise) = 'integer'
        AND amount_paise <> 0
        AND amount_paise BETWEEN -9000000000000 AND 9000000000000
    ),
    UNIQUE (operation_id, account)
);
CREATE INDEX local_cash_adjustment_journal_op ON local_cash_adjustment_journal(operation_id);
CREATE TRIGGER local_cash_adjustment_journal_no_update BEFORE UPDATE ON local_cash_adjustment_journal
    BEGIN SELECT RAISE(ABORT, 'Cash adjustment journal is append only'); END;
CREATE TRIGGER local_cash_adjustment_journal_no_delete BEFORE DELETE ON local_cash_adjustment_journal
    BEGIN SELECT RAISE(ABORT, 'Cash adjustment journal is append only'); END;

PRAGMA user_version = 25;
