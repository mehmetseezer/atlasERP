-- pos · Mağazalar (üreten: atlas make:entity)
CREATE TABLE pos_stores (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  warehouse_id TEXT NOT NULL,
  pricelist_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  manager_id TEXT,
  technical_user_id TEXT,
  address TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX pos_stores_code_uq ON pos_stores (company_id, code);
CREATE INDEX pos_stores_warehouse_id_ix ON pos_stores (company_id, warehouse_id);
CREATE INDEX pos_stores_pricelist_id_ix ON pos_stores (company_id, pricelist_id);
CREATE INDEX pos_stores_customer_id_ix ON pos_stores (company_id, customer_id);
CREATE INDEX pos_stores_manager_id_ix ON pos_stores (company_id, manager_id);
CREATE INDEX pos_stores_technical_user_id_ix ON pos_stores (company_id, technical_user_id);
