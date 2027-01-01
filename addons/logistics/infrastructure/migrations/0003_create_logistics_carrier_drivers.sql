-- logistics · Dış şoförler (üreten: atlas make:entity)
CREATE TABLE logistics_carrier_drivers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  carrier_id TEXT NOT NULL REFERENCES logistics_carriers (id),
  national_id TEXT NOT NULL DEFAULT '',
  national_id_index TEXT,
  phone TEXT NOT NULL DEFAULT '',
  licence_class TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX logistics_carrier_drivers_company_ix ON logistics_carrier_drivers (company_id);
CREATE INDEX logistics_carrier_drivers_carrier_id_ix ON logistics_carrier_drivers (company_id, carrier_id);
CREATE INDEX logistics_carrier_drivers_national_id_ix ON logistics_carrier_drivers (company_id, national_id_index);
