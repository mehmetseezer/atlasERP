-- fleet · Sürücüler (üreten: atlas make:entity)
CREATE TABLE fleet_drivers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  employee_id TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  phone TEXT NOT NULL DEFAULT '',
  license_class TEXT,
  license_valid_to TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX fleet_drivers_company_ix ON fleet_drivers (company_id);
CREATE INDEX fleet_drivers_user_id_ix ON fleet_drivers (company_id, user_id);
