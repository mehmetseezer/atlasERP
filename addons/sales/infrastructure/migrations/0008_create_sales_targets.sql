-- sales · Satış hedefleri (üreten: atlas make:entity)
CREATE TABLE sales_targets (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  team_id TEXT REFERENCES sales_teams (id),
  user_id TEXT,
  year INTEGER NOT NULL,
  annual_revenue TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX sales_targets_company_ix ON sales_targets (company_id);
CREATE INDEX sales_targets_team_id_ix ON sales_targets (company_id, team_id);
CREATE INDEX sales_targets_user_id_ix ON sales_targets (company_id, user_id);
CREATE UNIQUE INDEX sales_targets_team_id_year_uq ON sales_targets (company_id, team_id, year);
CREATE UNIQUE INDEX sales_targets_user_id_year_uq ON sales_targets (company_id, user_id, year);
CREATE TABLE sales_target_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  target_id TEXT NOT NULL REFERENCES sales_targets (id),
  sequence INTEGER NOT NULL,
  month INTEGER NOT NULL,
  revenue TEXT NOT NULL
);
CREATE INDEX sales_target_lines_target_id_ix ON sales_target_lines (company_id, target_id, sequence);
