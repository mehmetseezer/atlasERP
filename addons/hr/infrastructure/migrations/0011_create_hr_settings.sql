-- hr · İnsan kaynakları ayarları (üreten: atlas make:settings)
CREATE TABLE hr_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  saturday_workday INTEGER NOT NULL DEFAULT 0,
  sunday_workday INTEGER NOT NULL DEFAULT 0,
  allow_advance INTEGER NOT NULL DEFAULT 0,
  probation_months INTEGER NOT NULL,
  accrual_from TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX hr_settings_uq ON hr_settings (company_id);
