-- payroll · Bordro ayarları (üreten: atlas make:settings)
CREATE TABLE payroll_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  day_basis TEXT NOT NULL,
  pay_sick_days INTEGER NOT NULL DEFAULT 0,
  monthly_hours INTEGER NOT NULL,
  payment_day INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX payroll_settings_uq ON payroll_settings (company_id);
