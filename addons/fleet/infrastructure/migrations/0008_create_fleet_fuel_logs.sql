-- fleet · Yakıt kayıtları (üreten: atlas make:entity)
CREATE TABLE fleet_fuel_logs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  vehicle_id TEXT NOT NULL REFERENCES fleet_vehicles (id),
  driver_id TEXT REFERENCES fleet_drivers (id),
  driver_user_id TEXT,
  fueled_on TEXT NOT NULL,
  liters TEXT NOT NULL,
  amount TEXT NOT NULL,
  odometer INTEGER,
  full_tank INTEGER NOT NULL DEFAULT 0,
  station TEXT NOT NULL DEFAULT '',
  vendor_id TEXT NOT NULL DEFAULT '',
  card_no TEXT NOT NULL DEFAULT '',
  receipt_no TEXT NOT NULL DEFAULT '',
  consumption TEXT,
  bill_id TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX fleet_fuel_logs_number_uq ON fleet_fuel_logs (company_id, number);
CREATE INDEX fleet_fuel_logs_vehicle_id_ix ON fleet_fuel_logs (company_id, vehicle_id);
CREATE INDEX fleet_fuel_logs_driver_id_ix ON fleet_fuel_logs (company_id, driver_id);
CREATE INDEX fleet_fuel_logs_driver_user_id_ix ON fleet_fuel_logs (company_id, driver_user_id);
