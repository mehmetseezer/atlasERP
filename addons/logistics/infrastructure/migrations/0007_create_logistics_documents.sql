-- logistics · Belgeler (üreten: atlas make:entity)
CREATE TABLE logistics_documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  owner TEXT NOT NULL,
  carrier_id TEXT REFERENCES logistics_carriers (id),
  carrier_vehicle_id TEXT REFERENCES logistics_carrier_vehicles (id),
  carrier_driver_id TEXT REFERENCES logistics_carrier_drivers (id),
  vehicle_id TEXT,
  driver_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  document_no TEXT NOT NULL DEFAULT '',
  valid_from TEXT,
  valid_to TEXT,
  responsible_id TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'current',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX logistics_documents_number_uq ON logistics_documents (company_id, number);
CREATE INDEX logistics_documents_status_ix ON logistics_documents (company_id, status);
CREATE INDEX logistics_documents_carrier_id_ix ON logistics_documents (company_id, carrier_id);
CREATE INDEX logistics_documents_carrier_vehicle_id_ix ON logistics_documents (company_id, carrier_vehicle_id);
CREATE INDEX logistics_documents_carrier_driver_id_ix ON logistics_documents (company_id, carrier_driver_id);
CREATE INDEX logistics_documents_vehicle_id_ix ON logistics_documents (company_id, vehicle_id);
CREATE INDEX logistics_documents_driver_id_ix ON logistics_documents (company_id, driver_id);
CREATE INDEX logistics_documents_responsible_id_ix ON logistics_documents (company_id, responsible_id);
