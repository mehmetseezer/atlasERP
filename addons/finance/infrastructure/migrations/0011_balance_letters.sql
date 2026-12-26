-- finance · Cari mutabakat mektubu (Modül Kitapçığı finance, "Cari › Mutabakat"): bakiye mektup günü dondurulur, yanıt izlenir
CREATE TABLE finance_balance_letters (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  -- Bakiye günü
  date TEXT NOT NULL,
  -- TL, borç − alacak: pozitifse cari borçludur
  balance TEXT NOT NULL,
  -- [{ currencyCode, balance }]: sıfır olmayan döviz bakiyeleri
  currencies TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('open','agreed','disputed','cancelled')),
  answer_date TEXT NOT NULL DEFAULT '',
  -- Mutabık değilse carinin bildirdiği bakiye (TL, aynı işaret kuralı)
  answer_balance TEXT NOT NULL DEFAULT '',
  answer_note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX finance_balance_letters_partner_ix ON finance_balance_letters (company_id, partner_id, date);
