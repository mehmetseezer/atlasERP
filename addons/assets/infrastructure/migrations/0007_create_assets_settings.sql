-- assets · Sabit kıymet ayarları (üreten: atlas make:settings)
CREATE TABLE assets_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  declining_max_rate TEXT NOT NULL,
  direct_expense_limit TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX assets_settings_uq ON assets_settings (company_id);
