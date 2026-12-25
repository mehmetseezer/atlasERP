-- fleet · Yasal takip (üreten: atlas make:entity)
CREATE TABLE fleet_compliances (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  vehicle_id TEXT NOT NULL REFERENCES fleet_vehicles (id),
  driver_user_id TEXT,
  type TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  policy_no TEXT NOT NULL DEFAULT '',
  insurer TEXT NOT NULL DEFAULT '',
  amount TEXT,
  paid_on TEXT,
  reminded_days INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX fleet_compliances_number_uq ON fleet_compliances (company_id, number);
CREATE INDEX fleet_compliances_vehicle_id_ix ON fleet_compliances (company_id, vehicle_id);
CREATE INDEX fleet_compliances_driver_user_id_ix ON fleet_compliances (company_id, driver_user_id);
