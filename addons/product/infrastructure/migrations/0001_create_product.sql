-- product modülü, birinci dilim (Modül Kitapçığı product, "Varlıklar"): kategori, özellik ve
-- değerleri, ürün şablonu, varyant, barkod ve ürüne özel birim çevrimi. Birimler base'in
-- UN/ECE kodlarıyla (C62, KGM, CT …) tutulur. Ağırlık ve hacim ondalık metin (float yok).
CREATE TABLE product_categories (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_categories_code_uq ON product_categories (company_id, code);

CREATE TABLE product_attributes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  display TEXT NOT NULL DEFAULT 'select' CHECK (display IN ('select','color','radio')),
  sequence INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_attributes_name_uq ON product_attributes (company_id, name);

CREATE TABLE product_attribute_values (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  attribute_id TEXT NOT NULL REFERENCES product_attributes (id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  color_hex TEXT NOT NULL DEFAULT '',
  sequence INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX product_attribute_values_code_uq ON product_attribute_values (company_id, attribute_id, code);

CREATE TABLE product_templates (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK (type IN ('stockable','consumable','service')),
  category_id TEXT REFERENCES product_categories (id),
  uom_code TEXT NOT NULL,
  sale_uom_code TEXT NOT NULL,
  purchase_uom_code TEXT NOT NULL,
  gtip_code TEXT NOT NULL DEFAULT '',
  can_be_sold INTEGER NOT NULL DEFAULT 1,
  can_be_purchased INTEGER NOT NULL DEFAULT 1,
  can_be_manufactured INTEGER NOT NULL DEFAULT 0,
  tracking TEXT NOT NULL DEFAULT 'none' CHECK (tracking IN ('none','lot','serial')),
  shelf_life_days INTEGER,
  weight TEXT,
  volume TEXT,
  dimensions TEXT NOT NULL DEFAULT '',
  lifecycle TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle IN ('draft','active','phase_out','obsolete')),
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_templates_code_uq ON product_templates (company_id, code);
CREATE INDEX product_templates_category_idx ON product_templates (company_id, category_id);

CREATE TABLE product_template_attributes (
  company_id TEXT NOT NULL,
  template_id TEXT NOT NULL REFERENCES product_templates (id),
  attribute_id TEXT NOT NULL REFERENCES product_attributes (id),
  value_id TEXT NOT NULL REFERENCES product_attribute_values (id),
  PRIMARY KEY (company_id, template_id, value_id)
);

CREATE TABLE product_variants (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  template_id TEXT NOT NULL REFERENCES product_templates (id),
  code TEXT NOT NULL,
  -- Sıralı özellik değeri kimlikleri ("id1,id2"); özelliksiz şablonun tek varyantında boş.
  combination TEXT NOT NULL DEFAULT '',
  name_suffix TEXT NOT NULL DEFAULT '',
  weight TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_variants_code_uq ON product_variants (company_id, code);
CREATE UNIQUE INDEX product_variants_combination_uq ON product_variants (company_id, template_id, combination);

CREATE TABLE product_barcodes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL REFERENCES product_variants (id),
  barcode TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('ean13','ean8','upc','code128','internal')),
  uom_code TEXT,
  qty TEXT NOT NULL DEFAULT '1',
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_barcodes_uq ON product_barcodes (company_id, barcode);
CREATE INDEX product_barcodes_variant_idx ON product_barcodes (company_id, variant_id);

CREATE TABLE product_uom_conversions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  template_id TEXT NOT NULL REFERENCES product_templates (id),
  from_uom_code TEXT NOT NULL,
  to_uom_code TEXT NOT NULL,
  -- 1 from = factor to; ondalık metin (ör. "12", "0.25")
  factor TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX product_uom_conversions_uq ON product_uom_conversions (company_id, template_id, from_uom_code, to_uom_code);
