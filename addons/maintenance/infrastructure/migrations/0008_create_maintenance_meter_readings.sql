-- maintenance · Sayaç okumaları (üreten: atlas make:entity)
CREATE TABLE maintenance_meter_readings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  meter_id TEXT NOT NULL REFERENCES maintenance_meters (id),
  read_on TEXT NOT NULL,
  value TEXT NOT NULL,
  replaced INTEGER NOT NULL DEFAULT 0,
  total_after TEXT,
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX maintenance_meter_readings_company_ix ON maintenance_meter_readings (company_id);
CREATE INDEX maintenance_meter_readings_meter_id_ix ON maintenance_meter_readings (company_id, meter_id);
