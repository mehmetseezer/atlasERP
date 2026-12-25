-- pos · Vardiyalar (üreten: atlas make:entity)
CREATE TABLE pos_shifts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  register_id TEXT NOT NULL REFERENCES pos_registers (id),
  store_id TEXT NOT NULL REFERENCES pos_stores (id),
  cashier_id TEXT NOT NULL,
  status TEXT,
  opened_at TEXT NOT NULL DEFAULT '',
  opening_cash TEXT NOT NULL,
  closed_at TEXT NOT NULL DEFAULT '',
  expected_cash TEXT,
  counted_cash TEXT,
  difference TEXT,
  approved_by_id TEXT,
  z_report_no TEXT NOT NULL DEFAULT '',
  receipt_count INTEGER,
  sales_total TEXT,
  return_total TEXT,
  cash_total TEXT,
  card_total TEXT,
  gift_total TEXT,
  invoice_id TEXT,
  return_invoice_id TEXT,
  post_error TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX pos_shifts_number_uq ON pos_shifts (company_id, number);
CREATE INDEX pos_shifts_register_id_ix ON pos_shifts (company_id, register_id);
CREATE INDEX pos_shifts_store_id_ix ON pos_shifts (company_id, store_id);
CREATE INDEX pos_shifts_cashier_id_ix ON pos_shifts (company_id, cashier_id);
CREATE INDEX pos_shifts_approved_by_id_ix ON pos_shifts (company_id, approved_by_id);
CREATE INDEX pos_shifts_invoice_id_ix ON pos_shifts (company_id, invoice_id);
CREATE INDEX pos_shifts_return_invoice_id_ix ON pos_shifts (company_id, return_invoice_id);
