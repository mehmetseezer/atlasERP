-- helpdesk · Ekipler (üreten: atlas make:entity)
CREATE TABLE helpdesk_teams (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  lead_user_id TEXT,
  assignment TEXT NOT NULL,
  work_start TEXT NOT NULL DEFAULT '',
  work_end TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX helpdesk_teams_company_ix ON helpdesk_teams (company_id);
CREATE INDEX helpdesk_teams_lead_user_id_ix ON helpdesk_teams (company_id, lead_user_id);
