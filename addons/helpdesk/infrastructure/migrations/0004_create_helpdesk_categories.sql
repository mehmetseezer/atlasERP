-- helpdesk · Kategoriler (üreten: atlas make:entity)
CREATE TABLE helpdesk_categories (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  parent_id TEXT REFERENCES helpdesk_categories (id),
  default_team_id TEXT REFERENCES helpdesk_teams (id),
  default_priority TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX helpdesk_categories_company_ix ON helpdesk_categories (company_id);
CREATE INDEX helpdesk_categories_parent_id_ix ON helpdesk_categories (company_id, parent_id);
CREATE INDEX helpdesk_categories_default_team_id_ix ON helpdesk_categories (company_id, default_team_id);
