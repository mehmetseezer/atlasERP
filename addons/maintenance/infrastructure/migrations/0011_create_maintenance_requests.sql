-- maintenance · Arıza bildirimleri (üreten: atlas make:entity)
CREATE TABLE maintenance_requests (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES maintenance_equipment_list (id),
  description TEXT NOT NULL DEFAULT '',
  equipment_stopped INTEGER NOT NULL DEFAULT 0,
  priority TEXT NOT NULL,
  failure_code_id TEXT REFERENCES maintenance_failure_codes (id),
  reported_by_id TEXT NOT NULL,
  work_order_id TEXT REFERENCES maintenance_work_orders (id),
  reject_reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX maintenance_requests_number_uq ON maintenance_requests (company_id, number);
CREATE INDEX maintenance_requests_status_ix ON maintenance_requests (company_id, status);
CREATE INDEX maintenance_requests_equipment_id_ix ON maintenance_requests (company_id, equipment_id);
CREATE INDEX maintenance_requests_failure_code_id_ix ON maintenance_requests (company_id, failure_code_id);
CREATE INDEX maintenance_requests_reported_by_id_ix ON maintenance_requests (company_id, reported_by_id);
CREATE INDEX maintenance_requests_work_order_id_ix ON maintenance_requests (company_id, work_order_id);
