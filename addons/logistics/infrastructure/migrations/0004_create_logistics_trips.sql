-- logistics · Seferler (üreten: atlas make:entity)
CREATE TABLE logistics_trips (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  source TEXT NOT NULL,
  vehicle_id TEXT,
  driver_id TEXT,
  carrier_id TEXT REFERENCES logistics_carriers (id),
  purchase_amount TEXT,
  carrier_vehicle_id TEXT REFERENCES logistics_carrier_vehicles (id),
  carrier_driver_id TEXT REFERENCES logistics_carrier_drivers (id),
  departs_on TEXT NOT NULL,
  returns_on TEXT,
  manager_id TEXT NOT NULL,
  plate TEXT NOT NULL DEFAULT '',
  revenue TEXT,
  cost TEXT,
  profit TEXT,
  departed_on TEXT,
  completed_on TEXT,
  bill_id TEXT,
  token TEXT NOT NULL DEFAULT '',
  cancel_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned',
  amount_total TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX logistics_trips_number_uq ON logistics_trips (company_id, number);
CREATE INDEX logistics_trips_status_ix ON logistics_trips (company_id, status);
CREATE INDEX logistics_trips_vehicle_id_ix ON logistics_trips (company_id, vehicle_id);
CREATE INDEX logistics_trips_driver_id_ix ON logistics_trips (company_id, driver_id);
CREATE INDEX logistics_trips_carrier_id_ix ON logistics_trips (company_id, carrier_id);
CREATE INDEX logistics_trips_carrier_vehicle_id_ix ON logistics_trips (company_id, carrier_vehicle_id);
CREATE INDEX logistics_trips_carrier_driver_id_ix ON logistics_trips (company_id, carrier_driver_id);
CREATE INDEX logistics_trips_manager_id_ix ON logistics_trips (company_id, manager_id);
CREATE INDEX logistics_trips_bill_id_ix ON logistics_trips (company_id, bill_id);
CREATE TABLE logistics_trip_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  trip_id TEXT NOT NULL REFERENCES logistics_trips (id),
  sequence INTEGER NOT NULL,
  kind TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  amount TEXT NOT NULL
);
CREATE INDEX logistics_trip_lines_trip_id_ix ON logistics_trip_lines (company_id, trip_id, sequence);
