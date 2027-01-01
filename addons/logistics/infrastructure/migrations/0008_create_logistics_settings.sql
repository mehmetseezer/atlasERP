-- logistics · Nakliye ayarları (üreten: atlas make:settings)
CREATE TABLE logistics_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  block_expired INTEGER NOT NULL DEFAULT 0,
  vat_rate INTEGER NOT NULL,
  withholding_code TEXT NOT NULL DEFAULT '',
  withhold_sale INTEGER NOT NULL DEFAULT 0,
  withhold_purchase INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX logistics_settings_uq ON logistics_settings (company_id);
