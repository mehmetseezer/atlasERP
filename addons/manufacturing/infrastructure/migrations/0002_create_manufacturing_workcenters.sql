-- manufacturing · İş merkezleri (üreten: atlas make:entity)
CREATE TABLE manufacturing_workcenters (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  capacity_hours TEXT NOT NULL,
  efficiency TEXT NOT NULL,
  cost_per_hour TEXT NOT NULL,
  down_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX manufacturing_workcenters_code_uq ON manufacturing_workcenters (company_id, code);
CREATE INDEX manufacturing_workcenters_status_ix ON manufacturing_workcenters (company_id, status);
