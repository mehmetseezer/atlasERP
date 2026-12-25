-- maintenance · Bakım planları (üreten: atlas make:entity)
CREATE TABLE maintenance_plans (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  equipment_id TEXT NOT NULL REFERENCES maintenance_equipment_list (id),
  basis TEXT NOT NULL,
  interval_count INTEGER,
  interval_unit TEXT,
  next_due_on TEXT,
  meter_id TEXT REFERENCES maintenance_meters (id),
  meter_interval TEXT,
  next_due_meter TEXT,
  checklist_id TEXT REFERENCES maintenance_checklists (id),
  team_id TEXT REFERENCES maintenance_teams (id),
  technician_id TEXT,
  priority TEXT NOT NULL,
  estimated_minutes INTEGER,
  stops_equipment INTEGER NOT NULL DEFAULT 0,
  last_done_on TEXT,
  last_done_meter TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX maintenance_plans_company_ix ON maintenance_plans (company_id);
CREATE INDEX maintenance_plans_status_ix ON maintenance_plans (company_id, status);
CREATE INDEX maintenance_plans_equipment_id_ix ON maintenance_plans (company_id, equipment_id);
CREATE INDEX maintenance_plans_meter_id_ix ON maintenance_plans (company_id, meter_id);
CREATE INDEX maintenance_plans_checklist_id_ix ON maintenance_plans (company_id, checklist_id);
CREATE INDEX maintenance_plans_team_id_ix ON maintenance_plans (company_id, team_id);
CREATE INDEX maintenance_plans_technician_id_ix ON maintenance_plans (company_id, technician_id);
CREATE TABLE maintenance_plan_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES maintenance_plans (id),
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL DEFAULT '',
  part_name TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL
);
CREATE INDEX maintenance_plan_lines_plan_id_ix ON maintenance_plan_lines (company_id, plan_id, sequence);
