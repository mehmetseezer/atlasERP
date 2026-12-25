-- maintenance · Sayaçlar (üreten: atlas make:entity)
CREATE TABLE maintenance_meters (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES maintenance_equipment_list (id),
  name TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL,
  current_value TEXT,
  total_value TEXT,
  last_read_on TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX maintenance_meters_company_ix ON maintenance_meters (company_id);
CREATE INDEX maintenance_meters_equipment_id_ix ON maintenance_meters (company_id, equipment_id);
