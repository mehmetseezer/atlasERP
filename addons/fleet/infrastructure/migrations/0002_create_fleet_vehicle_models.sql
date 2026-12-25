-- fleet · Araç markaları ve modelleri (üreten: atlas make:entity)
CREATE TABLE fleet_vehicle_models (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX fleet_vehicle_models_company_ix ON fleet_vehicle_models (company_id);
