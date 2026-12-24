-- accounting modülü, üçüncü dilim (Modül Kitapçığı accounting, "Varlıklar" ve "Ayarlar"): masraf merkezleri,
-- muhasebe parametreleri ve elle girilen fişin kesinleştirme onayı. Defterler ve mizan fiş satırlarından okunur.
CREATE TABLE accounting_cost_centers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES accounting_cost_centers (id),
  type TEXT NOT NULL CHECK (type IN ('production','service','admin','sales')),
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounting_cost_centers_code_uq ON accounting_cost_centers (company_id, code);
CREATE INDEX accounting_cost_centers_parent_ix ON accounting_cost_centers (company_id, parent_id);

-- Şirket başına tek satır; satır yoksa varsayılanlar geçerlidir
CREATE TABLE accounting_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- Boşsa elle girilen fiş onaya düşmez
  approval_threshold TEXT NOT NULL DEFAULT '',
  -- KDV mahsubunun fark hesapları; boşsa 360 ve 190
  vat_payable_account_id TEXT REFERENCES accounting_accounts (id),
  vat_carried_account_id TEXT REFERENCES accounting_accounts (id),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounting_settings_uq ON accounting_settings (company_id);

ALTER TABLE accounting_accounts ADD COLUMN requires_cost_center INTEGER NOT NULL DEFAULT 0;
ALTER TABLE accounting_journal_lines ADD COLUMN cost_center_id TEXT;
CREATE INDEX accounting_journal_lines_cost_center_ix ON accounting_journal_lines (company_id, cost_center_id);
-- Doluysa taslak fiş onay bekliyor; değiştirilemez
ALTER TABLE accounting_journal_entries ADD COLUMN approval_request_id TEXT;
