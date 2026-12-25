-- helpdesk · E-posta adresleri (üreten: atlas make:entity)
CREATE TABLE helpdesk_mailboxes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  team_id TEXT REFERENCES helpdesk_teams (id),
  imap_host TEXT NOT NULL DEFAULT '',
  imap_port INTEGER NOT NULL,
  imap_user TEXT NOT NULL DEFAULT '',
  signature TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX helpdesk_mailboxes_company_ix ON helpdesk_mailboxes (company_id);
CREATE INDEX helpdesk_mailboxes_team_id_ix ON helpdesk_mailboxes (company_id, team_id);
