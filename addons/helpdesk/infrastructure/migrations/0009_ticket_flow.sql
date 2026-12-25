-- helpdesk · Bilet kuralları: yazışma, SLA saati, sıralı atama ve posta kutusunda kalınan yer
ALTER TABLE helpdesk_tickets ADD COLUMN created_by TEXT;
ALTER TABLE helpdesk_tickets ADD COLUMN mailbox_id TEXT;
ALTER TABLE helpdesk_team_members ADD COLUMN last_assigned_at TEXT;
CREATE UNIQUE INDEX helpdesk_team_members_user_uq ON helpdesk_team_members (company_id, team_id, user_id);
CREATE UNIQUE INDEX helpdesk_mailboxes_address_uq ON helpdesk_mailboxes (company_id, address);

CREATE TABLE helpdesk_messages (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL REFERENCES helpdesk_tickets (id),
  author_type TEXT NOT NULL,
  author_id TEXT,
  author_name TEXT NOT NULL DEFAULT '',
  author_email TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0,
  attachments TEXT NOT NULL DEFAULT '',
  email_message_id TEXT,
  delivery TEXT NOT NULL DEFAULT 'none',
  delivery_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX helpdesk_messages_ticket_ix ON helpdesk_messages (company_id, ticket_id);
CREATE UNIQUE INDEX helpdesk_messages_email_uq ON helpdesk_messages (company_id, email_message_id);

CREATE TABLE helpdesk_ticket_clocks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL REFERENCES helpdesk_tickets (id),
  policy_id TEXT REFERENCES helpdesk_sla_policies (id),
  partner_group_id TEXT,
  started_at TEXT NOT NULL,
  first_response_due TEXT,
  first_response_warn_at TEXT,
  first_responded_at TEXT,
  first_response_warned INTEGER NOT NULL DEFAULT 0,
  first_response_breached INTEGER NOT NULL DEFAULT 0,
  resolution_due TEXT,
  resolution_warn_at TEXT,
  resolved_at TEXT,
  resolution_warned INTEGER NOT NULL DEFAULT 0,
  resolution_breached INTEGER NOT NULL DEFAULT 0,
  paused_at TEXT,
  paused_seconds INTEGER NOT NULL DEFAULT 0,
  closed_at TEXT
);
CREATE UNIQUE INDEX helpdesk_ticket_clocks_ticket_uq ON helpdesk_ticket_clocks (company_id, ticket_id);

CREATE TABLE helpdesk_mailbox_states (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  mailbox_id TEXT NOT NULL,
  account TEXT NOT NULL DEFAULT '',
  validity TEXT NOT NULL DEFAULT '',
  last_uid INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT,
  last_error TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX helpdesk_mailbox_states_mailbox_uq ON helpdesk_mailbox_states (company_id, mailbox_id);
