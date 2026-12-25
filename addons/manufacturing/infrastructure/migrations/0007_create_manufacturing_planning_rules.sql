-- manufacturing · Planlama kuralları (üreten: atlas make:entity)
CREATE TABLE manufacturing_planning_rules (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  warehouse_id TEXT,
  procurement TEXT NOT NULL,
  method TEXT NOT NULL,
  fixed_qty TEXT,
  period_days INTEGER,
  min_qty TEXT,
  multiple_qty TEXT,
  max_qty TEXT,
  safety_stock TEXT,
  max_stock TEXT,
  lead_days INTEGER,
  margin_days INTEGER,
  active INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX manufacturing_planning_rules_company_ix ON manufacturing_planning_rules (company_id);
CREATE INDEX manufacturing_planning_rules_variant_id_ix ON manufacturing_planning_rules (company_id, variant_id);
CREATE INDEX manufacturing_planning_rules_warehouse_id_ix ON manufacturing_planning_rules (company_id, warehouse_id);
