-- logistics · Hat fiyatları (üreten: atlas make:entity)
CREATE TABLE logistics_rates (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  load_place TEXT NOT NULL DEFAULT '',
  unload_place TEXT NOT NULL DEFAULT '',
  body TEXT,
  basis TEXT NOT NULL,
  price TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX logistics_rates_company_ix ON logistics_rates (company_id);
CREATE INDEX logistics_rates_customer_id_ix ON logistics_rates (company_id, customer_id);
