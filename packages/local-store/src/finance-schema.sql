CREATE TABLE local_finance_ops (
    operation_id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN (
        'expense.posted',
        'expense.reversed',
        'cash_movement.posted',
        'opening_cost.posted'
    )),
    request TEXT NOT NULL,
    payload TEXT NOT NULL,
    actor_id TEXT REFERENCES local_principals(id),
    business_date TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX local_finance_ops_date ON local_finance_ops(business_date, kind, operation_id);
CREATE TRIGGER local_finance_ops_no_update BEFORE UPDATE ON local_finance_ops
    BEGIN SELECT RAISE(ABORT, 'Finance operation history is append only'); END;
CREATE TRIGGER local_finance_ops_no_delete BEFORE DELETE ON local_finance_ops
    BEGIN SELECT RAISE(ABORT, 'Finance operation history is append only'); END;

CREATE TABLE local_finance_journal (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL REFERENCES local_finance_ops(operation_id),
    account TEXT NOT NULL CHECK (account IN (
        'cash',
        'bank',
        'upi_clearing',
        'operating_expense',
        'capital_assets',
        'owner_equity',
        'owner_drawings',
        'opening_equity',
        'cash_inflow_clearing'
    )),
    amount_paise INTEGER NOT NULL CHECK (
        typeof(amount_paise) = 'integer'
        AND amount_paise <> 0
        AND amount_paise BETWEEN -9000000000000 AND 9000000000000
    ),
    UNIQUE (operation_id, account)
);
CREATE INDEX local_finance_journal_account ON local_finance_journal(account, sequence);
CREATE TRIGGER local_finance_journal_no_update BEFORE UPDATE ON local_finance_journal
    BEGIN SELECT RAISE(ABORT, 'Finance journal is append only'); END;
CREATE TRIGGER local_finance_journal_no_delete BEFORE DELETE ON local_finance_journal
    BEGIN SELECT RAISE(ABORT, 'Finance journal is append only'); END;

CREATE TABLE local_expenses (
    id TEXT PRIMARY KEY NOT NULL REFERENCES local_finance_ops(operation_id),
    expense_date TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN (
        'shop_rent',
        'electricity',
        'internet_telephone',
        'employee_salaries',
        'transportation_delivery',
        'packaging',
        'repairs_maintenance',
        'cleaning',
        'marketing',
        'bank_payment_charges',
        'equipment_purchase',
        'other_operating'
    )),
    amount_paise INTEGER NOT NULL CHECK (
        typeof(amount_paise) = 'integer' AND amount_paise BETWEEN 1 AND 9000000000000
    ),
    description TEXT NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'upi', 'bank')),
    reference TEXT NOT NULL DEFAULT '',
    attachment_reference TEXT NOT NULL DEFAULT '',
    attachment_note TEXT NOT NULL DEFAULT '',
    created_by TEXT REFERENCES local_principals(id),
    authorized_by TEXT REFERENCES local_principals(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX local_expenses_reference_once
    ON local_expenses(expense_date, category, amount_paise, payment_method, reference)
    WHERE reference <> '';
CREATE INDEX local_expenses_date ON local_expenses(expense_date, id);
CREATE TRIGGER local_expenses_no_update BEFORE UPDATE ON local_expenses
    BEGIN SELECT RAISE(ABORT, 'Expense history is append only; post a reversal instead'); END;
CREATE TRIGGER local_expenses_no_delete BEFORE DELETE ON local_expenses
    BEGIN SELECT RAISE(ABORT, 'Expense history is append only; post a reversal instead'); END;

CREATE TABLE local_expense_reversals (
    operation_id TEXT PRIMARY KEY NOT NULL REFERENCES local_finance_ops(operation_id),
    expense_id TEXT NOT NULL UNIQUE REFERENCES local_expenses(id),
    reason TEXT NOT NULL,
    actor_id TEXT REFERENCES local_principals(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TRIGGER local_expense_reversals_no_update BEFORE UPDATE ON local_expense_reversals
    BEGIN SELECT RAISE(ABORT, 'Expense reversal history is append only'); END;
CREATE TRIGGER local_expense_reversals_no_delete BEFORE DELETE ON local_expense_reversals
    BEGIN SELECT RAISE(ABORT, 'Expense reversal history is append only'); END;

CREATE TABLE local_cash_movements (
    id TEXT PRIMARY KEY NOT NULL REFERENCES local_finance_ops(operation_id),
    movement_date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN (
        'opening_balance',
        'owner_contribution',
        'owner_withdrawal',
        'bank_deposit',
        'other_cash_in',
        'other_cash_out'
    )),
    amount_paise INTEGER NOT NULL CHECK (
        typeof(amount_paise) = 'integer' AND amount_paise BETWEEN 1 AND 9000000000000
    ),
    reason TEXT NOT NULL,
    reference TEXT NOT NULL DEFAULT '',
    actor_id TEXT REFERENCES local_principals(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX local_cash_movements_opening_once
    ON local_cash_movements(kind) WHERE kind = 'opening_balance';
CREATE INDEX local_cash_movements_date ON local_cash_movements(movement_date, id);
CREATE TRIGGER local_cash_movements_no_update BEFORE UPDATE ON local_cash_movements
    BEGIN SELECT RAISE(ABORT, 'Cash movement history is append only'); END;
CREATE TRIGGER local_cash_movements_no_delete BEFORE DELETE ON local_cash_movements
    BEGIN SELECT RAISE(ABORT, 'Cash movement history is append only'); END;

CREATE TABLE local_cost_journal (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL,
    business_date TEXT NOT NULL,
    account TEXT NOT NULL CHECK (account IN (
        'inventory',
        'cogs',
        'inventory_adjustment',
        'purchase_variance',
        'opening_equity'
    )),
    amount_paise INTEGER NOT NULL CHECK (
        typeof(amount_paise) = 'integer'
        AND amount_paise <> 0
        AND amount_paise BETWEEN -9000000000000 AND 9000000000000
    ),
    UNIQUE (operation_id, account)
);
CREATE INDEX local_cost_journal_account ON local_cost_journal(account, business_date, sequence);
CREATE TRIGGER local_cost_journal_no_update BEFORE UPDATE ON local_cost_journal
    BEGIN SELECT RAISE(ABORT, 'Cost journal is append only'); END;
CREATE TRIGGER local_cost_journal_no_delete BEFORE DELETE ON local_cost_journal
    BEGIN SELECT RAISE(ABORT, 'Cost journal is append only'); END;

CREATE TABLE local_cost_events (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id TEXT NOT NULL,
    product_id TEXT NOT NULL REFERENCES local_products(id),
    kind TEXT NOT NULL CHECK (kind IN (
        'opening_balance',
        'goods_received',
        'invoice_variance',
        'variance_reversal',
        'purchase_return',
        'sale',
        'sales_return',
        'stock_adjustment',
        'opening_cost'
    )),
    business_date TEXT NOT NULL,
    quantity_milli INTEGER NOT NULL CHECK (
        typeof(quantity_milli) = 'integer'
        AND quantity_milli BETWEEN -9000000000000 AND 9000000000000
    ),
    known_milli INTEGER NOT NULL DEFAULT 0 CHECK (
        typeof(known_milli) = 'integer'
        AND known_milli BETWEEN -9000000000000 AND 9000000000000
    ),
    unknown_milli INTEGER NOT NULL DEFAULT 0 CHECK (
        typeof(unknown_milli) = 'integer'
        AND unknown_milli BETWEEN -9000000000000 AND 9000000000000
    ),
    value_paise INTEGER NOT NULL CHECK (
        typeof(value_paise) = 'integer'
        AND value_paise BETWEEN -9000000000000 AND 9000000000000
    ),
    cogs_paise INTEGER NOT NULL DEFAULT 0 CHECK (
        typeof(cogs_paise) = 'integer'
        AND cogs_paise BETWEEN -9000000000000 AND 9000000000000
    ),
    source_id TEXT,
    line_index INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (
        quantity_milli <> 0 OR value_paise <> 0 OR known_milli <> 0 OR unknown_milli <> 0
    )
);
CREATE INDEX local_cost_events_product ON local_cost_events(product_id, business_date, sequence);
CREATE INDEX local_cost_events_operation ON local_cost_events(operation_id, sequence);
CREATE INDEX local_cost_events_kind_date ON local_cost_events(kind, business_date, sequence);
CREATE INDEX local_cost_events_source ON local_cost_events(source_id, product_id, kind);
CREATE TRIGGER local_cost_events_no_update BEFORE UPDATE ON local_cost_events
    BEGIN SELECT RAISE(ABORT, 'Cost events are append only'); END;
CREATE TRIGGER local_cost_events_no_delete BEFORE DELETE ON local_cost_events
    BEGIN SELECT RAISE(ABORT, 'Cost events are append only'); END;

CREATE TABLE local_inventory_cost (
    product_id TEXT PRIMARY KEY NOT NULL REFERENCES local_products(id),
    on_hand_milli INTEGER NOT NULL CHECK (
        typeof(on_hand_milli) = 'integer' AND on_hand_milli BETWEEN 0 AND 9000000000000
    ),
    known_milli INTEGER NOT NULL CHECK (
        typeof(known_milli) = 'integer' AND known_milli BETWEEN 0 AND 9000000000000
    ),
    unknown_milli INTEGER NOT NULL CHECK (
        typeof(unknown_milli) = 'integer' AND unknown_milli BETWEEN 0 AND 9000000000000
    ),
    value_paise INTEGER NOT NULL CHECK (
        typeof(value_paise) = 'integer'
        AND value_paise BETWEEN 0 AND 9000000000000
    ),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (known_milli + unknown_milli = on_hand_milli)
);
CREATE TRIGGER local_inventory_cost_no_delete BEFORE DELETE ON local_inventory_cost
    BEGIN SELECT RAISE(ABORT, 'Inventory cost state must be retained'); END;

PRAGMA user_version = 26;
