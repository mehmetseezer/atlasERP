-- product · Markalar (üreten: atlas make:entity)
CREATE TABLE product_brands (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX product_brands_company_ix ON product_brands (company_id);
CREATE UNIQUE INDEX product_brands_name_uq ON product_brands (company_id, name) WHERE name <> '';
