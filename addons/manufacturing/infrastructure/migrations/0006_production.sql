-- manufacturing · iş emrinin malzemesi, operasyonları, üretim bildirimleri ve maliyeti (elle yazıldı).
-- Maliyet kolonları yalnızca `manufacturing.cost.read` izniyle okunur (GetWorkOrderProduction).
ALTER TABLE manufacturing_work_orders ADD COLUMN overhead_rate TEXT NOT NULL DEFAULT '0';
ALTER TABLE manufacturing_work_orders ADD COLUMN standard_unit_cost TEXT;
ALTER TABLE manufacturing_work_orders ADD COLUMN material_cost TEXT;
ALTER TABLE manufacturing_work_orders ADD COLUMN operation_cost TEXT;
ALTER TABLE manufacturing_work_orders ADD COLUMN overhead_cost TEXT;
CREATE INDEX manufacturing_work_orders_source_ix ON manufacturing_work_orders (company_id, source, source_id);
CREATE TABLE manufacturing_wo_materials (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES manufacturing_work_orders (id),
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  uom_code TEXT NOT NULL,
  -- Rota adımı; boşsa üretim bildiriminde tüketilir
  operation_no INTEGER,
  -- Stok tutulmayan malzeme rezerve edilmez ve eksik sayılmaz
  is_stocked INTEGER NOT NULL DEFAULT 1,
  qty_required TEXT NOT NULL,
  qty_reserved TEXT NOT NULL DEFAULT '0.000',
  qty_consumed TEXT NOT NULL DEFAULT '0.000',
  value_consumed TEXT NOT NULL DEFAULT '0.00'
);
CREATE INDEX manufacturing_wo_materials_order_ix ON manufacturing_wo_materials (company_id, work_order_id, sequence);
CREATE INDEX manufacturing_wo_materials_variant_ix ON manufacturing_wo_materials (company_id, variant_id);
CREATE TABLE manufacturing_wo_operations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES manufacturing_work_orders (id),
  sequence INTEGER NOT NULL,
  name TEXT NOT NULL,
  workcenter_id TEXT NOT NULL REFERENCES manufacturing_workcenters (id),
  -- Serbest bırakıldığı andaki süre ve ücretler
  setup_minutes TEXT NOT NULL,
  run_minutes TEXT NOT NULL,
  efficiency TEXT NOT NULL,
  cost_per_hour TEXT NOT NULL,
  quality_check INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('pending', 'ready', 'in_progress', 'paused', 'done')),
  qty_done TEXT NOT NULL DEFAULT '0.000',
  qty_scrap TEXT NOT NULL DEFAULT '0.000',
  duration_minutes TEXT NOT NULL DEFAULT '0.00',
  -- Süren çalışmanın başlangıcı; duraklatınca süreye eklenip boşalır
  running_since TEXT,
  started_at TEXT,
  finished_at TEXT,
  operator_user_id TEXT
);
CREATE INDEX manufacturing_wo_operations_order_ix ON manufacturing_wo_operations (company_id, work_order_id, sequence);
CREATE INDEX manufacturing_wo_operations_workcenter_ix ON manufacturing_wo_operations (company_id, workcenter_id, status);
CREATE TABLE manufacturing_wo_reports (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES manufacturing_work_orders (id),
  date TEXT NOT NULL,
  qty TEXT NOT NULL,
  scrap TEXT NOT NULL,
  lot_no TEXT NOT NULL DEFAULT '',
  transfer_no TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX manufacturing_wo_reports_order_ix ON manufacturing_wo_reports (company_id, work_order_id, created_at);
