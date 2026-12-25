-- manufacturing · İş emirleri (üreten: atlas make:entity)
CREATE TABLE manufacturing_work_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  bom_id TEXT NOT NULL REFERENCES manufacturing_boms (id),
  routing_id TEXT REFERENCES manufacturing_routings (id),
  qty_planned TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  planned_start TEXT,
  planned_end TEXT,
  lot_no TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT '',
  source_line_id TEXT NOT NULL DEFAULT '',
  source_no TEXT NOT NULL DEFAULT '',
  qty_produced TEXT,
  qty_scrapped TEXT,
  actual_start TEXT,
  actual_end TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX manufacturing_work_orders_number_uq ON manufacturing_work_orders (company_id, number);
CREATE INDEX manufacturing_work_orders_status_ix ON manufacturing_work_orders (company_id, status);
CREATE INDEX manufacturing_work_orders_variant_id_ix ON manufacturing_work_orders (company_id, variant_id);
CREATE INDEX manufacturing_work_orders_bom_id_ix ON manufacturing_work_orders (company_id, bom_id);
CREATE INDEX manufacturing_work_orders_routing_id_ix ON manufacturing_work_orders (company_id, routing_id);
CREATE INDEX manufacturing_work_orders_warehouse_id_ix ON manufacturing_work_orders (company_id, warehouse_id);
