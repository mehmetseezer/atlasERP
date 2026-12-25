-- fleet · Sürücü atamaları (üreten: atlas make:entity)
CREATE TABLE fleet_assignments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL REFERENCES fleet_vehicles (id),
  driver_id TEXT NOT NULL REFERENCES fleet_drivers (id),
  driver_user_id TEXT,
  starts_on TEXT NOT NULL,
  start_km INTEGER NOT NULL,
  ends_on TEXT,
  end_km INTEGER,
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX fleet_assignments_company_ix ON fleet_assignments (company_id);
CREATE INDEX fleet_assignments_vehicle_id_ix ON fleet_assignments (company_id, vehicle_id);
CREATE INDEX fleet_assignments_driver_id_ix ON fleet_assignments (company_id, driver_id);
CREATE INDEX fleet_assignments_driver_user_id_ix ON fleet_assignments (company_id, driver_user_id);
