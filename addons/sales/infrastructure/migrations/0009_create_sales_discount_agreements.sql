-- sales · İskonto anlaşmaları (üreten: atlas make:entity)
CREATE TABLE sales_discount_agreements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  customer_scope TEXT NOT NULL,
  partner_group_id TEXT,
  customer_id TEXT,
  product_scope TEXT NOT NULL,
  category_id TEXT,
  variant_id TEXT,
  percent TEXT NOT NULL,
  min_qty TEXT,
  min_amount TEXT,
  valid_from TEXT,
  valid_to TEXT,
  stackable INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_discount_agreements_code_uq ON sales_discount_agreements (company_id, code);
CREATE INDEX sales_discount_agreements_partner_group_id_ix ON sales_discount_agreements (company_id, partner_group_id);
CREATE INDEX sales_discount_agreements_customer_id_ix ON sales_discount_agreements (company_id, customer_id);
CREATE INDEX sales_discount_agreements_category_id_ix ON sales_discount_agreements (company_id, category_id);
CREATE INDEX sales_discount_agreements_variant_id_ix ON sales_discount_agreements (company_id, variant_id);
