-- sales · Satış ekipleri (üreten: atlas make:entity)
CREATE TABLE sales_teams (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  leader_id TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX sales_teams_code_uq ON sales_teams (company_id, code);
CREATE INDEX sales_teams_leader_id_ix ON sales_teams (company_id, leader_id);
CREATE TABLE sales_team_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES sales_teams (id),
  sequence INTEGER NOT NULL,
  user_id TEXT NOT NULL
);
CREATE INDEX sales_team_lines_team_id_ix ON sales_team_lines (company_id, team_id, sequence);
-- Bir kişi tek ekiptedir: satışı ve hedefi iki kez sayılmaz.
CREATE UNIQUE INDEX sales_team_lines_user_id_uq ON sales_team_lines (company_id, user_id);
