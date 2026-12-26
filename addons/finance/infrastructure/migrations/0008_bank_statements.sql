-- finance · Banka ekstresi ve eşleştirme (Modül Kitapçığı finance, iş kuralı 12, kabul 9)
CREATE TABLE finance_bank_statements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  bank_account_id TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('csv','mt940','camt053')),
  file_name TEXT NOT NULL,
  period_from TEXT NOT NULL,
  period_to TEXT NOT NULL,
  -- Dosyada bakiye yoksa boş
  opening_balance TEXT NOT NULL DEFAULT '',
  closing_balance TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('imported','reconciling','done')),
  created_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX finance_bank_statements_list_ix ON finance_bank_statements (company_id, period_to);

CREATE TABLE finance_bank_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  statement_id TEXT NOT NULL,
  bank_account_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  date TEXT NOT NULL,
  value_date TEXT NOT NULL,
  -- İşaretli: giriş pozitif, çıkış negatif
  amount TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  -- Uygulamada şifrelenir (ADR-0017)
  counterparty_iban TEXT NOT NULL DEFAULT '',
  counterparty_name TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  -- Aynı hareket çakışan dönemli ikinci dosyada yeniden eklenmez
  fingerprint TEXT NOT NULL,
  match_status TEXT NOT NULL CHECK (match_status IN ('unmatched','suggested','matched','ignored')),
  suggested_kind TEXT NOT NULL DEFAULT '' CHECK (suggested_kind IN ('','move','payment','transfer','entry','ignore')),
  suggested_by TEXT NOT NULL DEFAULT '' CHECK (suggested_by IN ('','reference','iban','rule','amount')),
  suggested_ref TEXT NOT NULL DEFAULT '',
  suggested_partner_id TEXT NOT NULL DEFAULT '',
  -- Eşleşen kasa/banka defteri hareketi ve belgesi
  move_id TEXT,
  doc_type TEXT NOT NULL DEFAULT '' CHECK (doc_type IN ('','payment','entry','instrument')),
  doc_id TEXT NOT NULL DEFAULT '',
  doc_no TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_bank_lines_fingerprint_uq ON finance_bank_lines (company_id, bank_account_id, fingerprint);
CREATE UNIQUE INDEX finance_bank_lines_move_uq ON finance_bank_lines (company_id, move_id);
CREATE INDEX finance_bank_lines_statement_ix ON finance_bank_lines (company_id, statement_id, sequence);
CREATE INDEX finance_bank_lines_status_ix ON finance_bank_lines (company_id, match_status);
CREATE INDEX finance_bank_lines_doc_ix ON finance_bank_lines (company_id, doc_id);

CREATE TABLE finance_bank_rules (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  priority INTEGER NOT NULL,
  field TEXT NOT NULL CHECK (field IN ('description','name','reference','iban')),
  pattern TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('any','in','out')),
  action TEXT NOT NULL CHECK (action IN ('partner','entry','ignore')),
  partner_id TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX finance_bank_rules_priority_ix ON finance_bank_rules (company_id, priority);

ALTER TABLE finance_settings ADD COLUMN bank_match_days INTEGER NOT NULL DEFAULT 3;
ALTER TABLE finance_settings ADD COLUMN bank_match_tolerance TEXT NOT NULL DEFAULT '0.00';
