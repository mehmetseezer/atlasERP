-- logistics · Taşıma işleri (üreten: atlas make:entity)
CREATE TABLE logistics_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  customer_ref TEXT NOT NULL DEFAULT '',
  sale_amount TEXT,
  owner_id TEXT NOT NULL,
  load_place TEXT NOT NULL DEFAULT '',
  load_address TEXT NOT NULL DEFAULT '',
  load_on TEXT NOT NULL,
  load_time TEXT NOT NULL DEFAULT '',
  load_contact TEXT NOT NULL DEFAULT '',
  unload_place TEXT NOT NULL DEFAULT '',
  unload_address TEXT NOT NULL DEFAULT '',
  unload_on TEXT,
  unload_time TEXT NOT NULL DEFAULT '',
  receiver TEXT NOT NULL DEFAULT '',
  receiver_phone TEXT NOT NULL DEFAULT '',
  load_type TEXT NOT NULL,
  cargo TEXT NOT NULL DEFAULT '',
  weight_kg TEXT,
  pallets INTEGER,
  body TEXT,
  trip_id TEXT REFERENCES logistics_trips (id),
  cost TEXT,
  profit TEXT,
  delivered_on TEXT,
  delivered_to TEXT NOT NULL DEFAULT '',
  invoice_id TEXT,
  cancel_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX logistics_orders_number_uq ON logistics_orders (company_id, number);
CREATE INDEX logistics_orders_status_ix ON logistics_orders (company_id, status);
CREATE INDEX logistics_orders_customer_id_ix ON logistics_orders (company_id, customer_id);
CREATE INDEX logistics_orders_owner_id_ix ON logistics_orders (company_id, owner_id);
CREATE INDEX logistics_orders_trip_id_ix ON logistics_orders (company_id, trip_id);
CREATE INDEX logistics_orders_invoice_id_ix ON logistics_orders (company_id, invoice_id);
