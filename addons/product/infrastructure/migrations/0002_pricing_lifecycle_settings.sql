-- product modülü, ikinci dilim (Modül Kitapçığı product): vergi grubu, satış fiyat listeleri,
-- referans maliyet (product.cost.read ile görülür) ve ürün ayarları. Tutar ve miktarlar ondalık metin.
CREATE TABLE product_tax_groups (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  -- base vergi kimlikleri, virgülle ayrılmış
  sale_tax_ids TEXT NOT NULL DEFAULT '',
  purchase_tax_ids TEXT NOT NULL DEFAULT '',
  otv_list TEXT NOT NULL DEFAULT '' CHECK (otv_list IN ('', 'I', 'II', 'III', 'IV')),
  withholding_code TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_tax_groups_code_uq ON product_tax_groups (company_id, code);

ALTER TABLE product_templates ADD COLUMN tax_group_id TEXT REFERENCES product_tax_groups (id);
ALTER TABLE product_templates ADD COLUMN standard_cost TEXT;
ALTER TABLE product_categories ADD COLUMN default_tax_group_id TEXT REFERENCES product_tax_groups (id);

CREATE TABLE product_pricelists (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'sale' CHECK (type IN ('sale')),
  valid_from TEXT NOT NULL DEFAULT '',
  valid_to TEXT NOT NULL DEFAULT '',
  includes_tax INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 10,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_pricelists_code_uq ON product_pricelists (company_id, code);

CREATE TABLE product_pricelist_items (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  pricelist_id TEXT NOT NULL REFERENCES product_pricelists (id),
  applies_to TEXT NOT NULL CHECK (applies_to IN ('all', 'category', 'template', 'variant')),
  target_id TEXT,
  min_qty TEXT NOT NULL DEFAULT '0',
  -- Boşsa ürünün satış birimi
  uom_code TEXT,
  -- Ölçek 4
  price TEXT NOT NULL,
  valid_from TEXT NOT NULL DEFAULT '',
  valid_to TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX product_pricelist_items_list_idx ON product_pricelist_items (company_id, pricelist_id);
CREATE INDEX product_pricelist_items_target_idx ON product_pricelist_items (company_id, applies_to, target_id);

CREATE TABLE product_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_code_pattern TEXT NOT NULL DEFAULT '{kod}',
  default_tax_group_id TEXT,
  default_uom_code TEXT NOT NULL DEFAULT 'C62',
  internal_barcode_prefix TEXT NOT NULL DEFAULT '200',
  phase_out_purchase TEXT NOT NULL DEFAULT 'block' CHECK (phase_out_purchase IN ('allow', 'block')),
  price_notify_user_ids TEXT NOT NULL DEFAULT '',
  obsolete_notify_user_ids TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_settings_company ON product_settings (company_id);
