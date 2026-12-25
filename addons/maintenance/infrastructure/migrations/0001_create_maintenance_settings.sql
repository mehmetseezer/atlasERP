-- maintenance · Bakım ayarları (üreten: atlas make:settings)
CREATE TABLE maintenance_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  lead_days INTEGER NOT NULL,
  due_basis TEXT NOT NULL,
  verify_step INTEGER NOT NULL DEFAULT 0,
  hourly_cost TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX maintenance_settings_uq ON maintenance_settings (company_id);
