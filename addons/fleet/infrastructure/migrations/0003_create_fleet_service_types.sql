-- fleet · Servis türleri (üreten: atlas make:entity)
CREATE TABLE fleet_service_types (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  interval_km INTEGER,
  interval_months INTEGER,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX fleet_service_types_code_uq ON fleet_service_types (company_id, code);
