-- maintenance · İş emrinin uygulama kayıtları ve ekipman duruşları (ADR-0025, ADR-0026)
CREATE TABLE maintenance_downtimes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES maintenance_equipment_list (id),
  kind TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  work_order_id TEXT REFERENCES maintenance_work_orders (id),
  started_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE INDEX maintenance_downtimes_equipment_ix ON maintenance_downtimes (company_id, equipment_id, started_at);
-- Bir ekipmanın aynı anda tek açık duruşu olur.
CREATE UNIQUE INDEX maintenance_downtimes_open_uq ON maintenance_downtimes (company_id, equipment_id) WHERE ended_at IS NULL;
CREATE TABLE maintenance_wo_checks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES maintenance_work_orders (id),
  sequence INTEGER NOT NULL,
  question TEXT NOT NULL,
  kind TEXT NOT NULL,
  mandatory INTEGER NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  min_value TEXT,
  max_value TEXT,
  answer TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  answered_by TEXT,
  answered_at TEXT
);
CREATE INDEX maintenance_wo_checks_order_ix ON maintenance_wo_checks (company_id, work_order_id, sequence);
CREATE TABLE maintenance_wo_parts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES maintenance_work_orders (id),
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL DEFAULT '',
  part_name TEXT NOT NULL DEFAULT '',
  planned_qty TEXT NOT NULL,
  issued_qty TEXT NOT NULL DEFAULT '0',
  value TEXT NOT NULL DEFAULT '0.00',
  warehouse_id TEXT NOT NULL DEFAULT '',
  transfer_no TEXT NOT NULL DEFAULT ''
);
CREATE INDEX maintenance_wo_parts_order_ix ON maintenance_wo_parts (company_id, work_order_id, sequence);
CREATE TABLE maintenance_wo_labor (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES maintenance_work_orders (id),
  user_id TEXT NOT NULL,
  worked_on TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  hourly_cost TEXT NOT NULL,
  cost TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX maintenance_wo_labor_order_ix ON maintenance_wo_labor (company_id, work_order_id, worked_on);
CREATE INDEX maintenance_meter_readings_latest_ix ON maintenance_meter_readings (company_id, meter_id, read_on, created_at);
CREATE INDEX maintenance_equipment_list_workcenter_ix ON maintenance_equipment_list (company_id, workcenter_id);
