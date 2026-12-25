-- helpdesk · Biletler (üreten: atlas make:entity)
CREATE TABLE helpdesk_tickets (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL,
  partner_id TEXT,
  requester_name TEXT NOT NULL DEFAULT '',
  requester_email TEXT NOT NULL DEFAULT '',
  category_id TEXT REFERENCES helpdesk_categories (id),
  priority TEXT,
  team_id TEXT REFERENCES helpdesk_teams (id),
  assignee_id TEXT,
  tags TEXT NOT NULL DEFAULT '',
  related_ticket_id TEXT REFERENCES helpdesk_tickets (id),
  status TEXT NOT NULL DEFAULT 'new',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX helpdesk_tickets_number_uq ON helpdesk_tickets (company_id, number);
CREATE INDEX helpdesk_tickets_status_ix ON helpdesk_tickets (company_id, status);
CREATE INDEX helpdesk_tickets_partner_id_ix ON helpdesk_tickets (company_id, partner_id);
CREATE INDEX helpdesk_tickets_category_id_ix ON helpdesk_tickets (company_id, category_id);
CREATE INDEX helpdesk_tickets_team_id_ix ON helpdesk_tickets (company_id, team_id);
CREATE INDEX helpdesk_tickets_assignee_id_ix ON helpdesk_tickets (company_id, assignee_id);
CREATE INDEX helpdesk_tickets_related_ticket_id_ix ON helpdesk_tickets (company_id, related_ticket_id);
