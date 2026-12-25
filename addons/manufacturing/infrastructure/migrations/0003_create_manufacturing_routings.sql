-- manufacturing · Rotalar (üreten: atlas make:entity)
CREATE TABLE manufacturing_routings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX manufacturing_routings_code_uq ON manufacturing_routings (company_id, code);
CREATE TABLE manufacturing_routing_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  routing_id TEXT NOT NULL REFERENCES manufacturing_routings (id),
  sequence INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  workcenter_id TEXT NOT NULL REFERENCES manufacturing_workcenters (id),
  setup_minutes TEXT NOT NULL,
  run_minutes TEXT NOT NULL,
  quality_check INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX manufacturing_routing_lines_routing_id_ix ON manufacturing_routing_lines (company_id, routing_id, sequence);
CREATE INDEX manufacturing_routing_lines_workcenter_id_ix ON manufacturing_routing_lines (company_id, workcenter_id);
