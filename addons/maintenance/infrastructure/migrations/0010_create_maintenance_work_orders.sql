-- maintenance · Bakım iş emirleri (üreten: atlas make:entity)
CREATE TABLE maintenance_work_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  equipment_id TEXT NOT NULL REFERENCES maintenance_equipment_list (id),
  type TEXT NOT NULL,
  priority TEXT NOT NULL,
  failure_code_id TEXT REFERENCES maintenance_failure_codes (id),
  team_id TEXT REFERENCES maintenance_teams (id),
  technician_id TEXT,
  planned_start TEXT,
  planned_end TEXT,
  estimated_minutes INTEGER,
  checklist_id TEXT REFERENCES maintenance_checklists (id),
  stops_equipment INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  plan_id TEXT REFERENCES maintenance_plans (id),
  due_on TEXT,
  source_id TEXT REFERENCES maintenance_work_orders (id),
  actual_start TEXT,
  actual_end TEXT,
  downtime_minutes INTEGER,
  labor_minutes INTEGER,
  labor_cost TEXT,
  parts_cost TEXT,
  root_cause TEXT NOT NULL DEFAULT '',
  resolution TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX maintenance_work_orders_number_uq ON maintenance_work_orders (company_id, number);
CREATE INDEX maintenance_work_orders_status_ix ON maintenance_work_orders (company_id, status);
CREATE INDEX maintenance_work_orders_equipment_id_ix ON maintenance_work_orders (company_id, equipment_id);
CREATE INDEX maintenance_work_orders_failure_code_id_ix ON maintenance_work_orders (company_id, failure_code_id);
CREATE INDEX maintenance_work_orders_team_id_ix ON maintenance_work_orders (company_id, team_id);
CREATE INDEX maintenance_work_orders_technician_id_ix ON maintenance_work_orders (company_id, technician_id);
CREATE INDEX maintenance_work_orders_checklist_id_ix ON maintenance_work_orders (company_id, checklist_id);
CREATE INDEX maintenance_work_orders_plan_id_ix ON maintenance_work_orders (company_id, plan_id);
CREATE INDEX maintenance_work_orders_source_id_ix ON maintenance_work_orders (company_id, source_id);
