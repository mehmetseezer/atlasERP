-- fleet · Yakıt kartı ekstresi (üreten: atlas make:entity)
CREATE TABLE fleet_card_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  plate TEXT NOT NULL DEFAULT '',
  vehicle_id TEXT REFERENCES fleet_vehicles (id),
  fueled_on TEXT NOT NULL,
  liters TEXT NOT NULL,
  amount TEXT NOT NULL,
  odometer INTEGER,
  station TEXT NOT NULL DEFAULT '',
  card_no TEXT NOT NULL DEFAULT '',
  receipt_no TEXT NOT NULL DEFAULT '',
  problem TEXT NOT NULL DEFAULT '',
  statement TEXT NOT NULL DEFAULT '',
  fuel_log_id TEXT REFERENCES fleet_fuel_logs (id),
  status TEXT NOT NULL DEFAULT 'pending',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX fleet_card_lines_company_ix ON fleet_card_lines (company_id);
CREATE INDEX fleet_card_lines_status_ix ON fleet_card_lines (company_id, status);
CREATE INDEX fleet_card_lines_vehicle_id_ix ON fleet_card_lines (company_id, vehicle_id);
CREATE INDEX fleet_card_lines_fuel_log_id_ix ON fleet_card_lines (company_id, fuel_log_id);
