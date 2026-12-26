-- helpdesk · Makaleler (üreten: atlas make:entity)
CREATE TABLE helpdesk_articles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  category_id TEXT REFERENCES helpdesk_categories (id),
  body TEXT NOT NULL DEFAULT '',
  is_public INTEGER NOT NULL DEFAULT 0,
  helpful_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX helpdesk_articles_number_uq ON helpdesk_articles (company_id, number);
CREATE INDEX helpdesk_articles_status_ix ON helpdesk_articles (company_id, status);
CREATE INDEX helpdesk_articles_category_id_ix ON helpdesk_articles (company_id, category_id);
