-- quality · Muayeneler (üreten: atlas make:entity)
CREATE TABLE quality_inspections (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES quality_plans (id),
  variant_id TEXT NOT NULL,
  lot_no TEXT NOT NULL DEFAULT '',
  qty_received TEXT NOT NULL,
  supplier_id TEXT,
  warehouse_id TEXT NOT NULL DEFAULT '',
  inspector_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  trigger TEXT,
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  source_no TEXT NOT NULL DEFAULT '',
  blocks_shipment INTEGER NOT NULL DEFAULT 0,
  held INTEGER NOT NULL DEFAULT 0,
  serials TEXT NOT NULL DEFAULT '',
  sample_size INTEGER,
  accept_number INTEGER,
  qty_accepted TEXT,
  qty_rejected TEXT,
  rejected_serials TEXT NOT NULL DEFAULT '',
  decided_on TEXT,
  decision_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX quality_inspections_number_uq ON quality_inspections (company_id, number);
CREATE INDEX quality_inspections_status_ix ON quality_inspections (company_id, status);
CREATE INDEX quality_inspections_plan_id_ix ON quality_inspections (company_id, plan_id);
CREATE INDEX quality_inspections_variant_id_ix ON quality_inspections (company_id, variant_id);
CREATE INDEX quality_inspections_supplier_id_ix ON quality_inspections (company_id, supplier_id);
CREATE INDEX quality_inspections_inspector_id_ix ON quality_inspections (company_id, inspector_id);
