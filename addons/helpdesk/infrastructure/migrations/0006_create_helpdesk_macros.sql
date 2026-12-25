-- helpdesk · Yanıt şablonları (üreten: atlas make:entity)
CREATE TABLE helpdesk_macros (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  next_status TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX helpdesk_macros_company_ix ON helpdesk_macros (company_id);
