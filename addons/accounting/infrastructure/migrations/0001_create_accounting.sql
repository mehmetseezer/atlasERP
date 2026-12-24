-- accounting modülü, birinci dilim (Modül Kitapçığı accounting, "Varlıklar"): hesap planı, mali yıl ve
-- dönemler, yevmiye fişi ve satırları. Tutarlar ondalık metindir; hesap Money ile yapılır.
CREATE TABLE accounting_accounts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES accounting_accounts (id),
  -- 1: sınıf, 2: grup, 3: ana hesap, 4 ve üstü: alt hesap
  level INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income','expense','cost','memo')),
  normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit','credit')),
  -- Yalnızca en alt seviye; alt hesap açılınca 0 olur
  is_postable INTEGER NOT NULL DEFAULT 0,
  -- Tek Düzen Hesap Planı'ndan gelen hesap silinemez
  is_system INTEGER NOT NULL DEFAULT 0,
  requires_partner INTEGER NOT NULL DEFAULT 0,
  -- Doluysa dövizli hesap: yalnızca bu para biriminde kayıt alır
  currency_code TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounting_accounts_code_uq ON accounting_accounts (company_id, code);
CREATE INDEX accounting_accounts_parent_ix ON accounting_accounts (company_id, parent_id);

CREATE TABLE accounting_fiscal_years (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  year INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closing','closed')),
  -- İş kuralı 11: maliyet hesapları seçeneği; yılda kayıt varken değiştirilemez
  cost_set TEXT NOT NULL CHECK (cost_set IN ('7A','7B')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounting_fiscal_years_uq ON accounting_fiscal_years (company_id, year);

CREATE TABLE accounting_periods (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  fiscal_year_id TEXT NOT NULL REFERENCES accounting_fiscal_years (id),
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','soft_locked','locked')),
  -- Dönem açıkken tek tek kilitlenen kaynak modüller (virgülle ayrılmış)
  locked_modules TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounting_periods_uq ON accounting_periods (company_id, start_date);
CREATE INDEX accounting_periods_year_ix ON accounting_periods (company_id, fiscal_year_id);

CREATE TABLE accounting_journal_entries (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- Fiş numarası; kesinleşince verilir
  number TEXT,
  -- Yevmiye madde numarası; dönem kapanışında sıralanarak verilir (iş kuralı 3)
  journal_no INTEGER,
  date TEXT NOT NULL,
  period_id TEXT NOT NULL REFERENCES accounting_periods (id),
  type TEXT NOT NULL CHECK (type IN ('general','receipt','payment','opening','closing','adjustment')),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','reversed')),
  -- Olaydan üretilen fişte dolu; elle girilen fişte boş (iş kuralı 12)
  source_module TEXT NOT NULL DEFAULT '',
  source_event TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  source_no TEXT NOT NULL DEFAULT '',
  total_debit TEXT NOT NULL DEFAULT '0.00',
  total_credit TEXT NOT NULL DEFAULT '0.00',
  reversal_of_id TEXT REFERENCES accounting_journal_entries (id),
  reversal_reason TEXT NOT NULL DEFAULT '',
  posted_at TEXT NOT NULL DEFAULT '',
  posted_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounting_journal_entries_number_uq ON accounting_journal_entries (company_id, number);
-- Bir fişin tek ters fişi olur
CREATE UNIQUE INDEX accounting_journal_entries_reversal_uq ON accounting_journal_entries (company_id, reversal_of_id);
CREATE INDEX accounting_journal_entries_date_ix ON accounting_journal_entries (company_id, date);
CREATE INDEX accounting_journal_entries_period_ix ON accounting_journal_entries (company_id, period_id, status);
CREATE INDEX accounting_journal_entries_source_ix ON accounting_journal_entries (company_id, source_module, source_id);

CREATE TABLE accounting_journal_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  entry_id TEXT NOT NULL REFERENCES accounting_journal_entries (id),
  sequence INTEGER NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounting_accounts (id),
  -- Mizan ve defterler dönem ve hesap bazında okur; fişle birlikte yazılır
  period_id TEXT NOT NULL REFERENCES accounting_periods (id),
  is_posted INTEGER NOT NULL DEFAULT 0,
  -- Yerel para
  debit TEXT NOT NULL DEFAULT '0.00',
  credit TEXT NOT NULL DEFAULT '0.00',
  currency_code TEXT NOT NULL,
  amount_currency TEXT NOT NULL,
  rate TEXT NOT NULL,
  partner_id TEXT,
  partner_code TEXT NOT NULL DEFAULT '',
  partner_name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  document_type TEXT NOT NULL DEFAULT '',
  document_no TEXT NOT NULL DEFAULT '',
  document_date TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX accounting_journal_lines_uq ON accounting_journal_lines (company_id, entry_id, sequence);
CREATE INDEX accounting_journal_lines_account_ix ON accounting_journal_lines (company_id, account_id, period_id);
CREATE INDEX accounting_journal_lines_partner_ix ON accounting_journal_lines (company_id, partner_id);
