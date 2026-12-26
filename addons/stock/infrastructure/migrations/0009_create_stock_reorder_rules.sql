-- stock · Yeniden sipariş kuralları (üreten: atlas make:entity)
CREATE TABLE stock_reorder_rules (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL REFERENCES stock_warehouses (id),
  min_qty TEXT NOT NULL,
  max_qty TEXT NOT NULL,
  multiple_qty TEXT,
  route TEXT NOT NULL,
  lead_days INTEGER,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX stock_reorder_rules_company_ix ON stock_reorder_rules (company_id);
CREATE INDEX stock_reorder_rules_variant_id_ix ON stock_reorder_rules (company_id, variant_id);
CREATE INDEX stock_reorder_rules_warehouse_id_ix ON stock_reorder_rules (company_id, warehouse_id);
CREATE UNIQUE INDEX stock_reorder_rules_variant_id_warehouse_id_uq ON stock_reorder_rules (company_id, variant_id, warehouse_id);
