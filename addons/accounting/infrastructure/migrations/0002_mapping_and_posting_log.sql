-- accounting modülü, ikinci dilim (Modül Kitapçığı accounting, "Varlıklar", iş kuralları 4–7): hesap belirleme
-- kuralları, olay işleme kaydı ve fiş satırında kasa/banka alt kaydı.
CREATE TABLE accounting_mapping_rules (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- Boşsa rolün geçtiği bütün olaylar
  event_type TEXT NOT NULL DEFAULT '',
  account_role TEXT NOT NULL,
  -- Koşullar: dolu olanların hepsi tutmalıdır. Cari grubu ve ürün kategorisi alt kayıtlarını da kapsar.
  partner_group_id TEXT,
  product_category_id TEXT,
  tax_id TEXT,
  currency_code TEXT,
  account_id TEXT NOT NULL REFERENCES accounting_accounts (id),
  priority INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX accounting_mapping_rules_role_ix ON accounting_mapping_rules (company_id, account_role);
CREATE INDEX accounting_mapping_rules_account_ix ON accounting_mapping_rules (company_id, account_id);

CREATE TABLE accounting_posting_log (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  source_module TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_no TEXT NOT NULL DEFAULT '',
  -- Belge tarihi; iptalde ters kaydın tarihi
  document_date TEXT NOT NULL,
  -- Olayın içeriği (JSON); yeniden işlerken okunur, outbox saklama süresine bağlı değildir
  payload TEXT NOT NULL,
  actor_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('posted','failed','skipped')),
  error TEXT NOT NULL DEFAULT '',
  entry_id TEXT REFERENCES accounting_journal_entries (id),
  attempts INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- İş kuralı 4: aynı olay ikinci kez işlenmez (Core inbox'tan ayrı ikinci güvence)
CREATE UNIQUE INDEX accounting_posting_log_event_uq ON accounting_posting_log (company_id, event_id);
CREATE INDEX accounting_posting_log_status_ix ON accounting_posting_log (company_id, status, occurred_at);
CREATE INDEX accounting_posting_log_source_ix ON accounting_posting_log (company_id, source_module, source_type, source_id);

-- Kasa ve banka hesabı, ayrı muhasebe hesabı açmadan bu alt kayıtla izlenir
ALTER TABLE accounting_journal_lines ADD COLUMN cashbox_id TEXT;
ALTER TABLE accounting_journal_lines ADD COLUMN bank_account_id TEXT;
