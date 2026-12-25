-- helpdesk · Destek ayarları (üreten: atlas make:settings)
CREATE TABLE helpdesk_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  default_priority TEXT NOT NULL,
  reopen_days INTEGER NOT NULL,
  auto_close_days INTEGER NOT NULL,
  notify_resolved INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX helpdesk_settings_uq ON helpdesk_settings (company_id);
