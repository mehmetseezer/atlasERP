-- quality · Kalite ayarları (üreten: atlas make:settings)
CREATE TABLE quality_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  critical_rejects_all INTEGER NOT NULL DEFAULT 0,
  default_sampling TEXT NOT NULL,
  block_shipment INTEGER NOT NULL DEFAULT 0,
  verify_days INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX quality_settings_uq ON quality_settings (company_id);
