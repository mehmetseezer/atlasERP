-- fleet · Filo ayarları (üreten: atlas make:settings)
CREATE TABLE fleet_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  reminder_days TEXT NOT NULL DEFAULT '',
  require_full_tank INTEGER NOT NULL DEFAULT 0,
  consumption_tolerance INTEGER NOT NULL,
  service_lead_km INTEGER NOT NULL,
  service_lead_days INTEGER NOT NULL,
  open_mtv INTEGER NOT NULL DEFAULT 0,
  card_columns TEXT NOT NULL,
  cost_center TEXT NOT NULL,
  vat_rate INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX fleet_settings_uq ON fleet_settings (company_id);
