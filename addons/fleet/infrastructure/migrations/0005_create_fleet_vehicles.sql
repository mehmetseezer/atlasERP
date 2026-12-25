-- fleet · Araçlar (üreten: atlas make:entity)
CREATE TABLE fleet_vehicles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  plate TEXT NOT NULL DEFAULT '',
  model_id TEXT NOT NULL REFERENCES fleet_vehicle_models (id),
  year INTEGER,
  fuel_type TEXT NOT NULL,
  usage TEXT NOT NULL,
  vin TEXT NOT NULL DEFAULT '',
  engine_no TEXT NOT NULL DEFAULT '',
  registration_no TEXT NOT NULL DEFAULT '',
  registered_on TEXT,
  ownership TEXT NOT NULL,
  lessor_id TEXT NOT NULL DEFAULT '',
  contract_start TEXT,
  contract_end TEXT,
  monthly_rent TEXT,
  asset_id TEXT NOT NULL DEFAULT '',
  department_id TEXT NOT NULL DEFAULT '',
  manager_id TEXT,
  driver_id TEXT REFERENCES fleet_drivers (id),
  driver_user_id TEXT,
  odometer INTEGER,
  total_km INTEGER,
  sold_on TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX fleet_vehicles_plate_uq ON fleet_vehicles (company_id, plate);
CREATE INDEX fleet_vehicles_status_ix ON fleet_vehicles (company_id, status);
CREATE INDEX fleet_vehicles_model_id_ix ON fleet_vehicles (company_id, model_id);
CREATE INDEX fleet_vehicles_manager_id_ix ON fleet_vehicles (company_id, manager_id);
CREATE INDEX fleet_vehicles_driver_id_ix ON fleet_vehicles (company_id, driver_id);
CREATE INDEX fleet_vehicles_driver_user_id_ix ON fleet_vehicles (company_id, driver_user_id);
