-- fleet · Km okumaları (üreten: atlas make:entity)
CREATE TABLE fleet_odometer_logs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL REFERENCES fleet_vehicles (id),
  driver_user_id TEXT,
  read_on TEXT NOT NULL,
  value INTEGER NOT NULL,
  replaced INTEGER NOT NULL DEFAULT 0,
  total_km INTEGER,
  source TEXT,
  source_id TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX fleet_odometer_logs_company_ix ON fleet_odometer_logs (company_id);
CREATE INDEX fleet_odometer_logs_vehicle_id_ix ON fleet_odometer_logs (company_id, vehicle_id);
CREATE INDEX fleet_odometer_logs_driver_user_id_ix ON fleet_odometer_logs (company_id, driver_user_id);
