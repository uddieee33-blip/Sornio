-- R16 GST accounting. Additive only. Historical invoices are not rewritten.
-- Input tax is recorded as unverified; nothing here is confirmed ITC.

CREATE TABLE IF NOT EXISTS local_gst_config (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    pricing_mode TEXT NOT NULL CHECK (pricing_mode IN ('exclusive', 'inclusive')),
    default_rate_bps INTEGER NOT NULL CHECK (
        typeof(default_rate_bps) = 'integer' AND default_rate_bps BETWEEN 0 AND 10000
    ),
    default_cess_bps INTEGER NOT NULL CHECK (
        typeof(default_cess_bps) = 'integer' AND default_cess_bps BETWEEN 0 AND 10000
    ),
    default_cess_fixed_paise INTEGER NOT NULL CHECK (
        typeof(default_cess_fixed_paise) = 'integer'
        AND default_cess_fixed_paise BETWEEN 0 AND 9000000000000
    ),
    revision INTEGER NOT NULL CHECK (revision > 0),
    updated_at TEXT NOT NULL,
    updated_by TEXT
);

CREATE TABLE IF NOT EXISTS local_product_tax (
    product_id TEXT PRIMARY KEY NOT NULL REFERENCES local_products(id),
    hsn_sac TEXT NOT NULL DEFAULT '',
    classification TEXT NOT NULL CHECK (
        classification IN ('taxable', 'exempt', 'nil', 'zero_rated', 'non_gst')
    ),
    rate_bps INTEGER NOT NULL CHECK (
        typeof(rate_bps) = 'integer' AND rate_bps BETWEEN 0 AND 10000
    ),
    cess_bps INTEGER NOT NULL CHECK (
        typeof(cess_bps) = 'integer' AND cess_bps BETWEEN 0 AND 10000
    ),
    cess_fixed_paise INTEGER NOT NULL CHECK (
        typeof(cess_fixed_paise) = 'integer' AND cess_fixed_paise BETWEEN 0 AND 9000000000000
    ),
    revision INTEGER NOT NULL CHECK (revision > 0),
    updated_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS local_product_tax_no_delete
    BEFORE DELETE ON local_product_tax
    BEGIN SELECT RAISE(ABORT, 'Product tax history must be retained'); END;

CREATE TABLE IF NOT EXISTS local_gst_ops (
    operation_id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL,
    request TEXT NOT NULL,
    payload TEXT NOT NULL,
    actor_id TEXT,
    business_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TRIGGER IF NOT EXISTS local_gst_ops_no_update
    BEFORE UPDATE ON local_gst_ops
    BEGIN SELECT RAISE(ABORT, 'GST operation history is append only'); END;
CREATE TRIGGER IF NOT EXISTS local_gst_ops_no_delete
    BEFORE DELETE ON local_gst_ops
    BEGIN SELECT RAISE(ABORT, 'GST operation history is append only'); END;

CREATE TABLE IF NOT EXISTS local_gst_documents (
    document_id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN (
        'sale', 'sales_return', 'purchase', 'purchase_return', 'debit_note'
    )),
    source_id TEXT,
    business_date TEXT NOT NULL,
    pricing_mode TEXT NOT NULL CHECK (pricing_mode IN ('exclusive', 'inclusive', 'unknown')),
    supply TEXT NOT NULL CHECK (supply IN ('intra', 'inter', 'unknown')),
    place_of_supply TEXT NOT NULL DEFAULT '',
    shop_state TEXT NOT NULL DEFAULT '',
    counterparty_gstin TEXT NOT NULL DEFAULT '',
    gstin_state_consistent INTEGER NOT NULL CHECK (gstin_state_consistent IN (0, 1)),
    components_known INTEGER NOT NULL CHECK (components_known IN (0, 1)),
    taxable_paise INTEGER NOT NULL,
    cgst_paise INTEGER NOT NULL,
    sgst_paise INTEGER NOT NULL,
    igst_paise INTEGER NOT NULL,
    cess_paise INTEGER NOT NULL,
    exempt_paise INTEGER NOT NULL,
    nil_paise INTEGER NOT NULL,
    zero_rated_paise INTEGER NOT NULL,
    non_gst_paise INTEGER NOT NULL,
    discount_paise INTEGER NOT NULL,
    gross_paise INTEGER NOT NULL,
    itc_eligibility TEXT NOT NULL CHECK (itc_eligibility IN (
        'not_applicable', 'unverified', 'ineligible', 'eligible_pending_reconciliation'
    )),
    reconciliation_status TEXT NOT NULL CHECK (reconciliation_status IN (
        'not_applicable', 'incomplete', 'unreconciled', 'matched_to_receipt', 'mismatch'
    )),
    rate_snapshot TEXT NOT NULL,
    created_at TEXT NOT NULL,
    CHECK (zero_rated_paise >= 0),
    CHECK (
        taxable_paise + zero_rated_paise + exempt_paise + nil_paise + non_gst_paise
        + cgst_paise + sgst_paise + igst_paise + cess_paise = gross_paise
    )
);
CREATE INDEX IF NOT EXISTS local_gst_documents_date
    ON local_gst_documents(business_date, kind, document_id);
CREATE INDEX IF NOT EXISTS local_gst_documents_source
    ON local_gst_documents(source_id, kind);
CREATE TRIGGER IF NOT EXISTS local_gst_documents_no_update
    BEFORE UPDATE ON local_gst_documents
    BEGIN SELECT RAISE(ABORT, 'GST documents are append only'); END;
CREATE TRIGGER IF NOT EXISTS local_gst_documents_no_delete
    BEFORE DELETE ON local_gst_documents
    BEGIN SELECT RAISE(ABORT, 'GST documents are append only'); END;

CREATE TABLE IF NOT EXISTS local_gst_lines (
    document_id TEXT NOT NULL REFERENCES local_gst_documents(document_id),
    line_index INTEGER NOT NULL,
    product_id TEXT NOT NULL,
    hsn_sac TEXT NOT NULL,
    classification TEXT NOT NULL,
    rate_bps INTEGER NOT NULL,
    cess_bps INTEGER NOT NULL,
    quantity_milli INTEGER NOT NULL,
    shelf_paise INTEGER NOT NULL,
    discount_paise INTEGER NOT NULL,
    taxable_paise INTEGER NOT NULL,
    cgst_paise INTEGER NOT NULL,
    sgst_paise INTEGER NOT NULL,
    igst_paise INTEGER NOT NULL,
    cess_paise INTEGER NOT NULL,
    exempt_paise INTEGER NOT NULL,
    nil_paise INTEGER NOT NULL,
    zero_rated_paise INTEGER NOT NULL,
    non_gst_paise INTEGER NOT NULL,
    PRIMARY KEY (document_id, line_index)
);
CREATE TRIGGER IF NOT EXISTS local_gst_lines_no_update
    BEFORE UPDATE ON local_gst_lines
    BEGIN SELECT RAISE(ABORT, 'GST lines are append only'); END;
CREATE TRIGGER IF NOT EXISTS local_gst_lines_no_delete
    BEFORE DELETE ON local_gst_lines
    BEGIN SELECT RAISE(ABORT, 'GST lines are append only'); END;

CREATE TABLE IF NOT EXISTS local_gst_journal (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL,
    account TEXT NOT NULL CHECK (account IN (
        'output_cgst', 'output_sgst', 'output_igst', 'output_cess',
        'output_cgst_reversal', 'output_sgst_reversal', 'output_igst_reversal', 'output_cess_reversal',
        'input_cgst_unverified', 'input_sgst_unverified', 'input_igst_unverified', 'input_cess_unverified',
        'input_cgst_ineligible', 'input_sgst_ineligible', 'input_igst_ineligible', 'input_cess_ineligible',
        'input_cgst_reversal', 'input_sgst_reversal', 'input_igst_reversal', 'input_cess_reversal',
        'sales_discount', 'discount_contra'
    )),
    amount_paise INTEGER NOT NULL CHECK (
        typeof(amount_paise) = 'integer'
        AND amount_paise <> 0
        AND amount_paise BETWEEN -9000000000000 AND 9000000000000
    ),
    UNIQUE (operation_id, account)
);
CREATE TRIGGER IF NOT EXISTS local_gst_journal_no_update
    BEFORE UPDATE ON local_gst_journal
    BEGIN SELECT RAISE(ABORT, 'GST journal is append only'); END;
CREATE TRIGGER IF NOT EXISTS local_gst_journal_no_delete
    BEFORE DELETE ON local_gst_journal
    BEGIN SELECT RAISE(ABORT, 'GST journal is append only'); END;

CREATE TABLE IF NOT EXISTS local_discount_events (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    line_index INTEGER,
    kind TEXT NOT NULL CHECK (kind IN (
        'item_fixed', 'item_percent', 'invoice_fixed', 'invoice_percent'
    )),
    basis_points INTEGER,
    requested_paise INTEGER NOT NULL,
    allocated_paise INTEGER NOT NULL,
    authorized_by TEXT,
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS local_discount_events_document
    ON local_discount_events(document_id, sequence);
CREATE TRIGGER IF NOT EXISTS local_discount_events_no_update
    BEFORE UPDATE ON local_discount_events
    BEGIN SELECT RAISE(ABORT, 'Discount history is append only'); END;
CREATE TRIGGER IF NOT EXISTS local_discount_events_no_delete
    BEFORE DELETE ON local_discount_events
    BEGIN SELECT RAISE(ABORT, 'Discount history is append only'); END;

CREATE TABLE IF NOT EXISTS local_supplier_tax (
    invoice_id TEXT PRIMARY KEY NOT NULL REFERENCES local_supplier_invoices(id),
    supplier_gstin TEXT NOT NULL DEFAULT '',
    invoice_date TEXT NOT NULL,
    taxable_paise INTEGER NOT NULL,
    cgst_paise INTEGER NOT NULL,
    sgst_paise INTEGER NOT NULL,
    igst_paise INTEGER NOT NULL,
    cess_paise INTEGER NOT NULL,
    exempt_paise INTEGER NOT NULL,
    nil_paise INTEGER NOT NULL,
    zero_rated_paise INTEGER NOT NULL,
    non_gst_paise INTEGER NOT NULL,
    gross_paise INTEGER NOT NULL,
    itc_eligibility TEXT NOT NULL,
    reconciliation_status TEXT NOT NULL,
    components_known INTEGER NOT NULL CHECK (components_known IN (0, 1)),
    CHECK (zero_rated_paise >= 0 AND zero_rated_paise <= taxable_paise + zero_rated_paise),
    CHECK (
        taxable_paise + zero_rated_paise + exempt_paise + nil_paise + non_gst_paise
        + cgst_paise + sgst_paise + igst_paise + cess_paise = gross_paise
    )
);
CREATE TRIGGER IF NOT EXISTS local_supplier_tax_no_update
    BEFORE UPDATE ON local_supplier_tax
    BEGIN SELECT RAISE(ABORT, 'Supplier tax snapshots are append only'); END;
CREATE TRIGGER IF NOT EXISTS local_supplier_tax_no_delete
    BEFORE DELETE ON local_supplier_tax
    BEGIN SELECT RAISE(ABORT, 'Supplier tax snapshots are append only'); END;

CREATE TABLE IF NOT EXISTS local_gst_sale_stage (
    operation_id TEXT PRIMARY KEY NOT NULL,
    subtotal_paise INTEGER NOT NULL,
    tax_paise INTEGER NOT NULL,
    line_totals TEXT NOT NULL,
    gst_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_backup_verifications (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    backup_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN (
        'export_checksum', 'isolated_restore_verified', 'restore_safety_copy'
    )),
    file_sha256 TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TRIGGER IF NOT EXISTS local_backup_verifications_no_update
    BEFORE UPDATE ON local_backup_verifications
    BEGIN SELECT RAISE(ABORT, 'Backup verification history is append only'); END;
CREATE TRIGGER IF NOT EXISTS local_backup_verifications_no_delete
    BEFORE DELETE ON local_backup_verifications
    BEGIN SELECT RAISE(ABORT, 'Backup verification history is append only'); END;

PRAGMA user_version = 27;
