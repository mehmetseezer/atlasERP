-- pos · Kasiyer yetkileri (üreten: atlas make:entity)
CREATE TABLE pos_cashiers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES pos_stores (id),
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  discount_limit TEXT,
  has_pin INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX pos_cashiers_company_ix ON pos_cashiers (company_id);
CREATE INDEX pos_cashiers_store_id_ix ON pos_cashiers (company_id, store_id);
CREATE INDEX pos_cashiers_user_id_ix ON pos_cashiers (company_id, user_id);
