-- logistics · Dış araçlar (üreten: atlas make:entity)
CREATE TABLE logistics_carrier_vehicles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  plate TEXT NOT NULL DEFAULT '',
  carrier_id TEXT NOT NULL REFERENCES logistics_carriers (id),
  ownership TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  body TEXT,
  trailer_plate TEXT NOT NULL DEFAULT '',
  capacity_kg INTEGER,
  active INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX logistics_carrier_vehicles_plate_uq ON logistics_carrier_vehicles (company_id, plate);
CREATE INDEX logistics_carrier_vehicles_carrier_id_ix ON logistics_carrier_vehicles (company_id, carrier_id);
