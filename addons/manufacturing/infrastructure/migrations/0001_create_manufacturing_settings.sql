-- manufacturing · Üretim ayarları (üreten: atlas make:settings)
CREATE TABLE manufacturing_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  consumption TEXT NOT NULL,
  enforce_sequence INTEGER NOT NULL DEFAULT 0,
  over_tolerance TEXT NOT NULL,
  overhead_rate TEXT NOT NULL,
  make_to_order TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX manufacturing_settings_uq ON manufacturing_settings (company_id);
