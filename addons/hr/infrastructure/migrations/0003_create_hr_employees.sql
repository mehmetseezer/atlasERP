-- hr · Personeller (üreten: atlas make:entity)
CREATE TABLE hr_employees (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  stage TEXT,
  department_id TEXT REFERENCES hr_departments (id),
  position_id TEXT REFERENCES hr_positions (id),
  manager_id TEXT REFERENCES hr_employees (id),
  hired_on TEXT,
  left_on TEXT,
  birth_date TEXT NOT NULL,
  gender TEXT,
  marital_status TEXT,
  children_count INTEGER,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  emergency_name TEXT NOT NULL DEFAULT '',
  emergency_phone TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_employees_number_uq ON hr_employees (company_id, number);
CREATE INDEX hr_employees_department_id_ix ON hr_employees (company_id, department_id);
CREATE INDEX hr_employees_position_id_ix ON hr_employees (company_id, position_id);
CREATE INDEX hr_employees_manager_id_ix ON hr_employees (company_id, manager_id);
CREATE INDEX hr_employees_user_id_ix ON hr_employees (company_id, user_id);
