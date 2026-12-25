-- helpdesk · Ekip üyeleri (üreten: atlas make:entity)
CREATE TABLE helpdesk_team_members (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  team_id TEXT NOT NULL REFERENCES helpdesk_teams (id),
  user_id TEXT NOT NULL,
  takes_tickets INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX helpdesk_team_members_company_ix ON helpdesk_team_members (company_id);
CREATE INDEX helpdesk_team_members_team_id_ix ON helpdesk_team_members (company_id, team_id);
CREATE INDEX helpdesk_team_members_user_id_ix ON helpdesk_team_members (company_id, user_id);
