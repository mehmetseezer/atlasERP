-- purchase modülü, birinci dilim (Modül Kitapçığı 15.4 "Varlıklar"): tedarikçi fiyatı, satın alma
-- siparişi ve satırları, ayarlar. Tutarlar belge para biriminde ondalık metin (float yok); birim
-- fiyat ölçek 4, miktar ölçek 3, tutarlar para biriminin küçük birimine yuvarlı.
CREATE TABLE purchase_supplier_prices (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  supplier_product_code TEXT NOT NULL DEFAULT '',
  supplier_product_name TEXT NOT NULL DEFAULT '',
  min_qty TEXT NOT NULL DEFAULT '0',
  unit_price TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  lead_days INTEGER,
  valid_from TEXT NOT NULL DEFAULT '',
  valid_to TEXT NOT NULL DEFAULT '',
  is_preferred INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX purchase_supplier_prices_lookup_ix ON purchase_supplier_prices (company_id, supplier_id, variant_id);
CREATE INDEX purchase_supplier_prices_variant_ix ON purchase_supplier_prices (company_id, variant_id);

CREATE TABLE purchase_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_approval','confirmed','done','cancelled')),
  supplier_id TEXT NOT NULL,
  contact_person_id TEXT,
  order_date TEXT NOT NULL,
  expected_date TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  payment_term_id TEXT,
  incoterm TEXT,
  warehouse_id TEXT,
  buyer_user_id TEXT,
  agreement_id TEXT,
  rfq_id TEXT,
  supplier_ref TEXT NOT NULL DEFAULT '',
  bill_policy TEXT NOT NULL DEFAULT 'received' CHECK (bill_policy IN ('received','ordered')),
  subtotal TEXT NOT NULL DEFAULT '0',
  discount_total TEXT NOT NULL DEFAULT '0',
  tax_total TEXT NOT NULL DEFAULT '0',
  withholding_total TEXT NOT NULL DEFAULT '0',
  total TEXT NOT NULL DEFAULT '0',
  total_local TEXT NOT NULL DEFAULT '0',
  receipt_status TEXT NOT NULL DEFAULT 'none' CHECK (receipt_status IN ('none','partial','full')),
  bill_status TEXT NOT NULL DEFAULT 'none' CHECK (bill_status IN ('none','partial','full')),
  approval_request_id TEXT,
  approval_reason TEXT NOT NULL DEFAULT '',
  cancel_reason TEXT NOT NULL DEFAULT '',
  confirmed_at TEXT NOT NULL DEFAULT '',
  notes_supplier TEXT NOT NULL DEFAULT '',
  notes_internal TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_orders_number_uq ON purchase_orders (company_id, number);
CREATE INDEX purchase_orders_supplier_ix ON purchase_orders (company_id, supplier_id, status);

CREATE TABLE purchase_order_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  supplier_product_code TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  qty_ordered TEXT NOT NULL,
  qty_received TEXT NOT NULL DEFAULT '0',
  qty_billed TEXT NOT NULL DEFAULT '0',
  qty_returned TEXT NOT NULL DEFAULT '0',
  uom_code TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  price_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (price_source IN ('manual','supplier_price','agreement','last_purchase')),
  discount TEXT NOT NULL DEFAULT '0',
  tax_ids TEXT NOT NULL DEFAULT '',
  tax_rate TEXT NOT NULL DEFAULT '0/1',
  withholding_code TEXT NOT NULL DEFAULT '',
  withholding_rate TEXT NOT NULL DEFAULT '0/1',
  line_gross TEXT NOT NULL DEFAULT '0',
  line_discount TEXT NOT NULL DEFAULT '0',
  line_subtotal TEXT NOT NULL DEFAULT '0',
  line_tax TEXT NOT NULL DEFAULT '0',
  line_withholding TEXT NOT NULL DEFAULT '0',
  line_total TEXT NOT NULL DEFAULT '0',
  expected_date TEXT NOT NULL DEFAULT '',
  requisition_line_id TEXT,
  cost_center_id TEXT
);
CREATE INDEX purchase_order_lines_order_ix ON purchase_order_lines (company_id, order_id, sequence);
CREATE INDEX purchase_order_lines_variant_ix ON purchase_order_lines (company_id, variant_id);

CREATE TABLE purchase_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  receipt_on_confirm INTEGER NOT NULL DEFAULT 1,
  receipt_tolerance TEXT NOT NULL DEFAULT '0',
  price_tolerance_percent TEXT NOT NULL DEFAULT '0',
  price_tolerance_amount TEXT NOT NULL DEFAULT '0',
  default_bill_policy TEXT NOT NULL DEFAULT 'received' CHECK (default_bill_policy IN ('received','ordered')),
  reorder_target TEXT NOT NULL DEFAULT 'requisition' CHECK (reorder_target IN ('requisition','order')),
  rfq_min_suppliers INTEGER NOT NULL DEFAULT 1,
  rfq_threshold TEXT NOT NULL DEFAULT '0',
  require_award_reason INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_settings_company_uq ON purchase_settings (company_id);
