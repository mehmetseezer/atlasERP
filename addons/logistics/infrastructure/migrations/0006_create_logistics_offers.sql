-- logistics · Nakliyeci teklifleri (üreten: atlas make:entity)
CREATE TABLE logistics_offers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  order_id TEXT NOT NULL REFERENCES logistics_orders (id),
  carrier_id TEXT NOT NULL REFERENCES logistics_carriers (id),
  amount TEXT NOT NULL,
  plate TEXT NOT NULL DEFAULT '',
  available_on TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX logistics_offers_number_uq ON logistics_offers (company_id, number);
CREATE INDEX logistics_offers_status_ix ON logistics_offers (company_id, status);
CREATE INDEX logistics_offers_order_id_ix ON logistics_offers (company_id, order_id);
CREATE INDEX logistics_offers_carrier_id_ix ON logistics_offers (company_id, carrier_id);
