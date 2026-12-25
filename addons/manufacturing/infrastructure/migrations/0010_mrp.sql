-- manufacturing · ihtiyaç planlaması (elle yazıldı). Öneriler ve ihtiyaç satırları son çalıştırmanındır; önceki
-- çalıştırmalardan yalnızca kabul edilmiş öneriler kalır.
CREATE TABLE manufacturing_mrp_runs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  trigger_kind TEXT NOT NULL CHECK (trigger_kind IN ('manual', 'nightly')),
  status TEXT NOT NULL CHECK (status IN ('current', 'superseded')),
  run_at TEXT NOT NULL,
  planned_on TEXT NOT NULL,
  horizon_days INTEGER NOT NULL,
  freeze_days INTEGER NOT NULL,
  item_count INTEGER NOT NULL,
  produce_count INTEGER NOT NULL,
  buy_count INTEGER NOT NULL,
  action_count INTEGER NOT NULL,
  late_count INTEGER NOT NULL,
  -- JSON: [{ kind, variantId, warehouseId, no, qty, date, ready }]
  warnings TEXT NOT NULL,
  warning_count INTEGER NOT NULL,
  user_id TEXT
);
CREATE UNIQUE INDEX manufacturing_mrp_runs_number_uq ON manufacturing_mrp_runs (company_id, number);
CREATE INDEX manufacturing_mrp_runs_status_ix ON manufacturing_mrp_runs (company_id, status);
CREATE TABLE manufacturing_mrp_suggestions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES manufacturing_mrp_runs (id),
  run_no TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('produce', 'buy', 'advance', 'postpone', 'decrease', 'cancel')),
  variant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  qty TEXT NOT NULL,
  -- İhtiyaç tarihi; due_date en erken gerçekleşebilecek tarihtir
  needed_date TEXT NOT NULL,
  start_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  delay_days INTEGER NOT NULL,
  level INTEGER NOT NULL,
  -- Değişiklik önerisinin açık belgesi ve bugünkü değerleri
  order_type TEXT NOT NULL DEFAULT '',
  order_id TEXT NOT NULL DEFAULT '',
  order_no TEXT NOT NULL DEFAULT '',
  order_date TEXT NOT NULL DEFAULT '',
  order_qty TEXT NOT NULL DEFAULT '',
  -- JSON: öneriyi doğuran doğrudan talepler ve kök talepler
  demand_refs TEXT NOT NULL,
  -- Yok sayılan aynı önerinin sonraki çalıştırmada tanınması için
  signature TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('new', 'accepted', 'ignored')),
  result_type TEXT NOT NULL DEFAULT '',
  result_id TEXT NOT NULL DEFAULT '',
  result_no TEXT NOT NULL DEFAULT '',
  decided_by TEXT,
  decided_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX manufacturing_mrp_suggestions_status_ix ON manufacturing_mrp_suggestions (company_id, status, kind, start_date);
CREATE INDEX manufacturing_mrp_suggestions_variant_ix ON manufacturing_mrp_suggestions (company_id, variant_id, warehouse_id);
CREATE TABLE manufacturing_mrp_requirements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES manufacturing_mrp_runs (id),
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  -- Talep boşsa satır kullanılmayan arzdır, arz boşsa karşılanamayan taleptir
  demand_kind TEXT NOT NULL DEFAULT '',
  demand_type TEXT NOT NULL DEFAULT '',
  demand_id TEXT NOT NULL DEFAULT '',
  demand_no TEXT NOT NULL DEFAULT '',
  demand_date TEXT NOT NULL DEFAULT '',
  supply_kind TEXT NOT NULL DEFAULT '',
  supply_type TEXT NOT NULL DEFAULT '',
  supply_id TEXT NOT NULL DEFAULT '',
  supply_no TEXT NOT NULL DEFAULT '',
  supply_date TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  delay_days INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX manufacturing_mrp_requirements_item_ix ON manufacturing_mrp_requirements (company_id, variant_id, warehouse_id, sequence);
