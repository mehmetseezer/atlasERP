-- sales modülü, birinci dilim (Modül Kitapçığı sales, "Varlıklar"): teklif, sipariş ve satırları,
-- müşteriye özel ticari ayar, kayıp nedeni ve ayarlar. Tutarlar belge para biriminde ondalık
-- metin (float yok); birim fiyat ölçek 4, tutarlar para biriminin küçük birimine yuvarlı.
CREATE TABLE sales_quotations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','sent','won','lost','expired','superseded')),
  customer_id TEXT NOT NULL,
  contact_person_id TEXT,
  invoice_address_id TEXT,
  delivery_address_id TEXT,
  document_date TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  pricelist_id TEXT,
  payment_term_id TEXT,
  incoterm TEXT,
  sales_rep_user_id TEXT,
  subtotal TEXT NOT NULL DEFAULT '0',
  discount_total TEXT NOT NULL DEFAULT '0',
  tax_total TEXT NOT NULL DEFAULT '0',
  withholding_total TEXT NOT NULL DEFAULT '0',
  total TEXT NOT NULL DEFAULT '0',
  total_local TEXT NOT NULL DEFAULT '0',
  notes_customer TEXT NOT NULL DEFAULT '',
  notes_internal TEXT NOT NULL DEFAULT '',
  lost_reason_id TEXT,
  lost_note TEXT NOT NULL DEFAULT '',
  order_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_quotations_number_uq ON sales_quotations (company_id, number);
CREATE INDEX sales_quotations_customer_ix ON sales_quotations (company_id, customer_id);

CREATE TABLE sales_quotation_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'product' CHECK (type IN ('product','section','note')),
  variant_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL DEFAULT '0',
  uom_code TEXT,
  list_price TEXT,
  unit_price TEXT NOT NULL DEFAULT '0',
  price_includes_tax INTEGER NOT NULL DEFAULT 0,
  discount1 TEXT NOT NULL DEFAULT '0',
  discount2 TEXT NOT NULL DEFAULT '0',
  discount3 TEXT NOT NULL DEFAULT '0',
  tax_ids TEXT NOT NULL DEFAULT '',
  tax_rate TEXT NOT NULL DEFAULT '0',
  exemption_code TEXT NOT NULL DEFAULT '',
  withholding_code TEXT NOT NULL DEFAULT '',
  withholding_rate TEXT NOT NULL DEFAULT '0',
  line_gross TEXT NOT NULL DEFAULT '0',
  line_discount TEXT NOT NULL DEFAULT '0',
  line_subtotal TEXT NOT NULL DEFAULT '0',
  line_tax TEXT NOT NULL DEFAULT '0',
  line_withholding TEXT NOT NULL DEFAULT '0',
  line_total TEXT NOT NULL DEFAULT '0',
  is_optional INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX sales_quotation_lines_doc_ix ON sales_quotation_lines (company_id, document_id, sequence);

CREATE TABLE sales_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_approval','on_hold','confirmed','done','cancelled')),
  quotation_id TEXT,
  customer_id TEXT NOT NULL,
  contact_person_id TEXT,
  invoice_address_id TEXT,
  delivery_address_id TEXT,
  document_date TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  pricelist_id TEXT,
  payment_term_id TEXT,
  incoterm TEXT,
  sales_rep_user_id TEXT,
  customer_po_no TEXT NOT NULL DEFAULT '',
  customer_po_date TEXT NOT NULL DEFAULT '',
  requested_date TEXT NOT NULL DEFAULT '',
  committed_date TEXT NOT NULL DEFAULT '',
  invoice_policy TEXT NOT NULL DEFAULT 'ordered' CHECK (invoice_policy IN ('ordered','delivered')),
  delivery_status TEXT NOT NULL DEFAULT 'none' CHECK (delivery_status IN ('none','partial','full')),
  invoice_status TEXT NOT NULL DEFAULT 'none' CHECK (invoice_status IN ('none','to_invoice','partial','full')),
  credit_check_result TEXT NOT NULL DEFAULT '',
  hold_reason TEXT NOT NULL DEFAULT '',
  subtotal TEXT NOT NULL DEFAULT '0',
  discount_total TEXT NOT NULL DEFAULT '0',
  tax_total TEXT NOT NULL DEFAULT '0',
  withholding_total TEXT NOT NULL DEFAULT '0',
  total TEXT NOT NULL DEFAULT '0',
  total_local TEXT NOT NULL DEFAULT '0',
  notes_customer TEXT NOT NULL DEFAULT '',
  notes_internal TEXT NOT NULL DEFAULT '',
  confirmed_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_orders_number_uq ON sales_orders (company_id, number);
CREATE INDEX sales_orders_customer_ix ON sales_orders (company_id, customer_id, status);

CREATE TABLE sales_order_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'product' CHECK (type IN ('product','section','note')),
  variant_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL DEFAULT '0',
  uom_code TEXT,
  list_price TEXT,
  unit_price TEXT NOT NULL DEFAULT '0',
  price_includes_tax INTEGER NOT NULL DEFAULT 0,
  discount1 TEXT NOT NULL DEFAULT '0',
  discount2 TEXT NOT NULL DEFAULT '0',
  discount3 TEXT NOT NULL DEFAULT '0',
  tax_ids TEXT NOT NULL DEFAULT '',
  tax_rate TEXT NOT NULL DEFAULT '0',
  exemption_code TEXT NOT NULL DEFAULT '',
  withholding_code TEXT NOT NULL DEFAULT '',
  withholding_rate TEXT NOT NULL DEFAULT '0',
  line_gross TEXT NOT NULL DEFAULT '0',
  line_discount TEXT NOT NULL DEFAULT '0',
  line_subtotal TEXT NOT NULL DEFAULT '0',
  line_tax TEXT NOT NULL DEFAULT '0',
  line_withholding TEXT NOT NULL DEFAULT '0',
  line_total TEXT NOT NULL DEFAULT '0',
  is_optional INTEGER NOT NULL DEFAULT 0,
  qty_delivered TEXT NOT NULL DEFAULT '0',
  qty_invoiced TEXT NOT NULL DEFAULT '0',
  qty_returned TEXT NOT NULL DEFAULT '0',
  requested_date TEXT NOT NULL DEFAULT ''
);
CREATE INDEX sales_order_lines_doc_ix ON sales_order_lines (company_id, document_id, sequence);

CREATE TABLE sales_customer_terms (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  pricelist_id TEXT,
  max_discount TEXT,
  invoice_policy TEXT CHECK (invoice_policy IS NULL OR invoice_policy IN ('ordered','delivered')),
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_customer_terms_customer_uq ON sales_customer_terms (company_id, customer_id);

CREATE TABLE sales_lost_reasons (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_lost_reasons_code_uq ON sales_lost_reasons (company_id, code);

CREATE TABLE sales_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  quotation_validity_days INTEGER NOT NULL DEFAULT 30,
  default_invoice_policy TEXT NOT NULL DEFAULT 'ordered' CHECK (default_invoice_policy IN ('ordered','delivered')),
  discount_levels INTEGER NOT NULL DEFAULT 3 CHECK (discount_levels BETWEEN 1 AND 3),
  credit_check TEXT NOT NULL DEFAULT 'block' CHECK (credit_check IN ('off','warn','block')),
  delivery_tolerance TEXT NOT NULL DEFAULT '0',
  show_margin INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_settings_company_uq ON sales_settings (company_id);
