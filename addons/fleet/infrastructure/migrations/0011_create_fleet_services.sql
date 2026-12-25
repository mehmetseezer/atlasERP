-- fleet · Servisler (üreten: atlas make:entity)
CREATE TABLE fleet_services (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  vehicle_id TEXT NOT NULL REFERENCES fleet_vehicles (id),
  driver_user_id TEXT,
  type_id TEXT NOT NULL REFERENCES fleet_service_types (id),
  done_on TEXT NOT NULL,
  odometer INTEGER,
  vendor_id TEXT NOT NULL DEFAULT '',
  cost TEXT,
  description TEXT NOT NULL DEFAULT '',
  next_due_km INTEGER,
  next_due_on TEXT,
  reminded_on TEXT,
  bill_id TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX fleet_services_number_uq ON fleet_services (company_id, number);
CREATE INDEX fleet_services_vehicle_id_ix ON fleet_services (company_id, vehicle_id);
CREATE INDEX fleet_services_driver_user_id_ix ON fleet_services (company_id, driver_user_id);
CREATE INDEX fleet_services_type_id_ix ON fleet_services (company_id, type_id);
