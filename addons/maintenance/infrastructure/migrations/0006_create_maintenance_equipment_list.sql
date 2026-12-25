-- maintenance · Ekipmanlar (üreten: atlas make:entity)
CREATE TABLE maintenance_equipment_list (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  type_id TEXT REFERENCES maintenance_equipment_types (id),
  parent_id TEXT REFERENCES maintenance_equipment_list (id),
  location TEXT NOT NULL DEFAULT '',
  criticality TEXT NOT NULL,
  team_id TEXT REFERENCES maintenance_teams (id),
  workcenter_id TEXT NOT NULL DEFAULT '',
  asset_id TEXT NOT NULL DEFAULT '',
  manufacturer TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  serial_no TEXT NOT NULL DEFAULT '',
  commissioned_on TEXT,
  warranty_until TEXT,
  down_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'operational',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX maintenance_equipment_list_code_uq ON maintenance_equipment_list (company_id, code);
CREATE INDEX maintenance_equipment_list_status_ix ON maintenance_equipment_list (company_id, status);
CREATE INDEX maintenance_equipment_list_type_id_ix ON maintenance_equipment_list (company_id, type_id);
CREATE INDEX maintenance_equipment_list_parent_id_ix ON maintenance_equipment_list (company_id, parent_id);
CREATE INDEX maintenance_equipment_list_team_id_ix ON maintenance_equipment_list (company_id, team_id);
