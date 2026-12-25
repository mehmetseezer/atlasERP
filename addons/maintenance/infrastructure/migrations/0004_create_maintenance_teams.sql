-- maintenance · Bakım ekipleri (üreten: atlas make:entity)
CREATE TABLE maintenance_teams (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  manager_id TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX maintenance_teams_code_uq ON maintenance_teams (company_id, code);
CREATE INDEX maintenance_teams_manager_id_ix ON maintenance_teams (company_id, manager_id);
CREATE TABLE maintenance_team_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES maintenance_teams (id),
  sequence INTEGER NOT NULL,
  user_id TEXT NOT NULL
);
CREATE INDEX maintenance_team_lines_team_id_ix ON maintenance_team_lines (company_id, team_id, sequence);
CREATE INDEX maintenance_team_lines_user_id_ix ON maintenance_team_lines (company_id, user_id);
