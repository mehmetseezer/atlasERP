-- crm · CRM ayarları (üreten: atlas make:settings)
CREATE TABLE crm_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  hot_lead_score INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX crm_settings_uq ON crm_settings (company_id);
