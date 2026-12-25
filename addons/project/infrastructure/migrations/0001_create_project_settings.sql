-- project · Proje ayarları (üreten: atlas make:settings)
CREATE TABLE project_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  time_unit TEXT NOT NULL,
  daily_limit TEXT NOT NULL,
  require_approval INTEGER NOT NULL DEFAULT 0,
  budget_alert INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX project_settings_uq ON project_settings (company_id);
