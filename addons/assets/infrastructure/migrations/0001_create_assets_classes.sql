-- assets · Kıymet sınıfları (üreten: atlas make:entity)
CREATE TABLE assets_classes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  default_life_months INTEGER NOT NULL,
  default_method TEXT NOT NULL,
  account_role_set TEXT NOT NULL DEFAULT '',
  is_intangible INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX assets_classes_code_uq ON assets_classes (company_id, code);
