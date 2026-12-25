-- helpdesk · SLA politikaları (üreten: atlas make:entity)
CREATE TABLE helpdesk_sla_policies (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  priority TEXT,
  category_id TEXT REFERENCES helpdesk_categories (id),
  partner_group_id TEXT,
  first_response_minutes INTEGER NOT NULL,
  resolution_minutes INTEGER NOT NULL,
  around_the_clock INTEGER NOT NULL DEFAULT 0,
  pause_on_pending INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX helpdesk_sla_policies_code_uq ON helpdesk_sla_policies (company_id, code);
CREATE INDEX helpdesk_sla_policies_category_id_ix ON helpdesk_sla_policies (company_id, category_id);
CREATE INDEX helpdesk_sla_policies_partner_group_id_ix ON helpdesk_sla_policies (company_id, partner_group_id);
