-- assets · Sabit kıymetler (üreten: atlas make:entity)
CREATE TABLE assets_assets (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  class_id TEXT NOT NULL REFERENCES assets_classes (id),
  acquisition_date TEXT NOT NULL,
  in_service_date TEXT,
  acquisition_cost TEXT NOT NULL,
  salvage_value TEXT,
  useful_life_months INTEGER,
  method TEXT,
  is_passenger_car INTEGER NOT NULL DEFAULT 0,
  location_id TEXT REFERENCES assets_locations (id),
  custodian_user_id TEXT,
  cost_center TEXT NOT NULL DEFAULT '',
  serial_no TEXT NOT NULL DEFAULT '',
  vendor_bill_id TEXT,
  warranty_until TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX assets_assets_code_uq ON assets_assets (company_id, code);
CREATE INDEX assets_assets_status_ix ON assets_assets (company_id, status);
CREATE INDEX assets_assets_class_id_ix ON assets_assets (company_id, class_id);
CREATE INDEX assets_assets_location_id_ix ON assets_assets (company_id, location_id);
CREATE INDEX assets_assets_custodian_user_id_ix ON assets_assets (company_id, custodian_user_id);
CREATE INDEX assets_assets_vendor_bill_id_ix ON assets_assets (company_id, vendor_bill_id);
