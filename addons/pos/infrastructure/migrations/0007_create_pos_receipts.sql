-- pos · Fişler (üreten: atlas make:entity)
CREATE TABLE pos_receipts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  kind TEXT,
  status TEXT,
  shift_id TEXT REFERENCES pos_shifts (id),
  register_id TEXT REFERENCES pos_registers (id),
  store_id TEXT NOT NULL REFERENCES pos_stores (id),
  cashier_id TEXT NOT NULL,
  partner_id TEXT,
  sold_on TEXT,
  sold_at TEXT NOT NULL DEFAULT '',
  subtotal TEXT,
  discount_total TEXT,
  tax_total TEXT,
  total TEXT,
  ecr_receipt_no TEXT NOT NULL DEFAULT '',
  ecr_status TEXT NOT NULL DEFAULT '',
  earchive_no TEXT NOT NULL DEFAULT '',
  original_id TEXT NOT NULL DEFAULT '',
  gift_card_id TEXT NOT NULL DEFAULT '',
  approved_by_id TEXT NOT NULL DEFAULT '',
  offline INTEGER NOT NULL DEFAULT 0,
  offline_uuid TEXT NOT NULL DEFAULT '',
  buyer TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX pos_receipts_number_uq ON pos_receipts (company_id, number);
CREATE INDEX pos_receipts_shift_id_ix ON pos_receipts (company_id, shift_id);
CREATE INDEX pos_receipts_register_id_ix ON pos_receipts (company_id, register_id);
CREATE INDEX pos_receipts_store_id_ix ON pos_receipts (company_id, store_id);
CREATE INDEX pos_receipts_cashier_id_ix ON pos_receipts (company_id, cashier_id);
CREATE INDEX pos_receipts_partner_id_ix ON pos_receipts (company_id, partner_id);
