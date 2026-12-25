-- quality · Kontrol planları (üreten: atlas make:entity)
CREATE TABLE quality_plans (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  trigger TEXT NOT NULL,
  product_id TEXT,
  category_id TEXT,
  supplier_id TEXT,
  workcenter_id TEXT NOT NULL DEFAULT '',
  sampling TEXT NOT NULL,
  sample_value TEXT,
  aql_table_id TEXT REFERENCES quality_aql_tables (id),
  blocks_shipment INTEGER NOT NULL DEFAULT 0,
  inspector_id TEXT,
  reject_notify_id TEXT,
  certificate_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX quality_plans_code_uq ON quality_plans (company_id, code);
CREATE INDEX quality_plans_product_id_ix ON quality_plans (company_id, product_id);
CREATE INDEX quality_plans_category_id_ix ON quality_plans (company_id, category_id);
CREATE INDEX quality_plans_supplier_id_ix ON quality_plans (company_id, supplier_id);
CREATE INDEX quality_plans_aql_table_id_ix ON quality_plans (company_id, aql_table_id);
CREATE INDEX quality_plans_inspector_id_ix ON quality_plans (company_id, inspector_id);
CREATE INDEX quality_plans_reject_notify_id_ix ON quality_plans (company_id, reject_notify_id);
CREATE TABLE quality_plan_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES quality_plans (id),
  sequence INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  nominal TEXT,
  lower_limit TEXT,
  upper_limit TEXT,
  choices TEXT NOT NULL DEFAULT '',
  accepted TEXT NOT NULL DEFAULT '',
  critical INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX quality_plan_lines_plan_id_ix ON quality_plan_lines (company_id, plan_id, sequence);
