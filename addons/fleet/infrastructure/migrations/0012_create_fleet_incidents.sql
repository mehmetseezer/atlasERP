-- fleet · Hasar ve cezalar (üreten: atlas make:entity)
CREATE TABLE fleet_incidents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  vehicle_id TEXT NOT NULL REFERENCES fleet_vehicles (id),
  type TEXT NOT NULL,
  occurred_on TEXT NOT NULL,
  driver_id TEXT REFERENCES fleet_drivers (id),
  driver_user_id TEXT,
  amount TEXT,
  reference_no TEXT NOT NULL DEFAULT '',
  due_on TEXT,
  charged_to_driver INTEGER NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX fleet_incidents_number_uq ON fleet_incidents (company_id, number);
CREATE INDEX fleet_incidents_vehicle_id_ix ON fleet_incidents (company_id, vehicle_id);
CREATE INDEX fleet_incidents_driver_id_ix ON fleet_incidents (company_id, driver_id);
CREATE INDEX fleet_incidents_driver_user_id_ix ON fleet_incidents (company_id, driver_user_id);
