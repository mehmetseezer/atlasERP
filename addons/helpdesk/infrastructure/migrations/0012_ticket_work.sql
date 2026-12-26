-- helpdesk · Birleştirme, memnuniyet anketi ve bilete harcanan süre
ALTER TABLE helpdesk_tickets ADD COLUMN merged_into_id TEXT REFERENCES helpdesk_tickets (id);
ALTER TABLE helpdesk_tickets ADD COLUMN project_id TEXT;
ALTER TABLE helpdesk_tickets ADD COLUMN survey_sent_at TEXT;
ALTER TABLE helpdesk_tickets ADD COLUMN csat_score INTEGER;
ALTER TABLE helpdesk_tickets ADD COLUMN csat_comment TEXT NOT NULL DEFAULT '';
ALTER TABLE helpdesk_tickets ADD COLUMN csat_at TEXT;
CREATE INDEX helpdesk_tickets_merged_into_ix ON helpdesk_tickets (company_id, merged_into_id);

CREATE TABLE helpdesk_time_entries (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL REFERENCES helpdesk_tickets (id),
  user_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  hours TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  billable INTEGER NOT NULL DEFAULT 1,
  project_id TEXT,
  project_entry_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX helpdesk_time_entries_ticket_ix ON helpdesk_time_entries (company_id, ticket_id);
