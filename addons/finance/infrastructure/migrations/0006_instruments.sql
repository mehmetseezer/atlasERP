-- finance modülü, çek ve senet (Modül Kitapçığı finance, "Varlıklar", iş kuralları 10 ve 11; ADR-0021):
-- evrak kartı, hareketi, bordrosu ve bordro satırı; cari ve kasa/banka defterinde yeni belge türleri.
CREATE TABLE finance_instruments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cheque','note')),
  direction TEXT NOT NULL CHECK (direction IN ('received','issued')),
  state TEXT NOT NULL CHECK (state IN ('draft','portfolio','bank_collection','bank_guarantee','endorsed','issued','paid','bounced','returned','cancelled')),
  -- Son hareketin tarihi; sonraki bordro bundan önceye tarihlenemez
  state_date TEXT NOT NULL,
  serial_no TEXT NOT NULL,
  drawer_name TEXT NOT NULL DEFAULT '',
  -- Uygulamada şifrelenir (ADR-0017): keşideci VKN/TCKN'si, hesap numarası, karekod içeriği
  drawer_tax_no TEXT NOT NULL DEFAULT '',
  bank_id TEXT,
  branch TEXT NOT NULL DEFAULT '',
  account_no TEXT NOT NULL DEFAULT '',
  qr_data TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL,
  issue_place TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  amount TEXT NOT NULL,
  -- Alış/veriş günündeki kur; sonraki bütün hareketler bu kurla yazılır
  rate TEXT NOT NULL DEFAULT '1',
  amount_local TEXT NOT NULL DEFAULT '0.00',
  -- Alınanda evrakı veren müşteri, verilende evrakı alan cari
  partner_id TEXT NOT NULL,
  endorsed_to_partner_id TEXT,
  -- Tahsil ya da teminattaki banka hesabı; verilen çekte keşide edilen hesap
  bank_account_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  -- İş kuralı 10; iade ve iptalde boşalır, aynı numara yeniden girilebilir
  duplicate_key TEXT,
  created_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_instruments_duplicate_uq ON finance_instruments (company_id, duplicate_key);
CREATE INDEX finance_instruments_list_ix ON finance_instruments (company_id, direction, state, due_date);
CREATE INDEX finance_instruments_partner_ix ON finance_instruments (company_id, partner_id);

CREATE TABLE finance_instrument_slips (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('received','issued')),
  kind TEXT NOT NULL CHECK (kind IN ('cheque','note')),
  type TEXT NOT NULL CHECK (type IN ('receive','issue','endorse','to_collection','to_guarantee','collected','bounced','return','to_portfolio')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','cancelled')),
  date TEXT NOT NULL,
  partner_id TEXT,
  cashbox_id TEXT,
  bank_account_id TEXT,
  currency_code TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  cancel_reason TEXT NOT NULL DEFAULT '',
  posted_at TEXT NOT NULL DEFAULT '',
  posted_by TEXT,
  cancelled_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_instrument_slips_number_uq ON finance_instrument_slips (company_id, number);
CREATE INDEX finance_instrument_slips_list_ix ON finance_instrument_slips (company_id, date);

-- Bordronun evrakı. Alış ve veriş bordrosunda evrak kartı satırla birlikte `draft` durumunda açılır.
CREATE TABLE finance_instrument_slip_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  slip_id TEXT NOT NULL,
  instrument_id TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_instrument_slip_lines_uq ON finance_instrument_slip_lines (company_id, slip_id, instrument_id);
CREATE INDEX finance_instrument_slip_lines_instrument_ix ON finance_instrument_slip_lines (company_id, instrument_id);

-- Yalnızca kesinleşen bordro yazar. Bordro iptal edilince satır silinmez, `cancelled_at` dolar.
CREATE TABLE finance_instrument_moves (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  instrument_id TEXT NOT NULL,
  slip_id TEXT NOT NULL,
  -- Evrak içinde sıra; en büyüğü son harekettir
  sequence INTEGER NOT NULL,
  date TEXT NOT NULL,
  from_state TEXT NOT NULL,
  to_state TEXT NOT NULL,
  partner_id TEXT,
  cashbox_id TEXT,
  bank_account_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  cancelled_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_instrument_moves_uq ON finance_instrument_moves (company_id, instrument_id, sequence);
CREATE INDEX finance_instrument_moves_slip_ix ON finance_instrument_moves (company_id, slip_id);

-- İş kuralı 11: çekler riske dahil mi, karşılıksızda otomatik bloke; vade uyarısının günü (0: kapalı) ve alıcısı
ALTER TABLE finance_settings ADD COLUMN instruments_in_risk INTEGER NOT NULL DEFAULT 1;
ALTER TABLE finance_settings ADD COLUMN block_on_bounce INTEGER NOT NULL DEFAULT 0;
ALTER TABLE finance_settings ADD COLUMN instrument_notice_days INTEGER NOT NULL DEFAULT 3;
ALTER TABLE finance_settings ADD COLUMN instrument_owner_user_id TEXT;

-- CHECK listesi değiştirilemediği için iki defter yeni belge türleriyle yeniden oluşturulur; satırlar aynen taşınır.
CREATE TABLE finance_partner_ledger_next (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  -- instrument: çek/senetle kapatma, instrument_return: karşılıksız ya da iade edilen evrakın geri yazılan tutarı
  doc_type TEXT NOT NULL CHECK (doc_type IN ('invoice','invoice_cancel','payment','payment_cancel','opening','instrument','instrument_return','instrument_cancel')),
  doc_id TEXT NOT NULL,
  doc_no TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  debit TEXT NOT NULL DEFAULT '0.00',
  credit TEXT NOT NULL DEFAULT '0.00',
  currency_code TEXT NOT NULL,
  amount_currency TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  residual TEXT NOT NULL DEFAULT '0.00',
  is_opening INTEGER NOT NULL DEFAULT 0,
  instrument_id TEXT,
  created_at TEXT NOT NULL
);
INSERT INTO finance_partner_ledger_next (id, company_id, partner_id, date, due_date, doc_type, doc_id, doc_no, description, debit, credit, currency_code, amount_currency, rate, residual, is_opening, created_at)
  SELECT id, company_id, partner_id, date, due_date, doc_type, doc_id, doc_no, description, debit, credit, currency_code, amount_currency, rate, residual, is_opening, created_at FROM finance_partner_ledger;
DROP TABLE finance_partner_ledger;
ALTER TABLE finance_partner_ledger_next RENAME TO finance_partner_ledger;
CREATE INDEX finance_partner_ledger_partner_ix ON finance_partner_ledger (company_id, partner_id, date);
CREATE INDEX finance_partner_ledger_doc_ix ON finance_partner_ledger (company_id, doc_type, doc_id);
CREATE INDEX finance_partner_ledger_instrument_ix ON finance_partner_ledger (company_id, instrument_id);

CREATE TABLE finance_money_moves_next (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('cashbox','bank')),
  account_id TEXT NOT NULL,
  date TEXT NOT NULL,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('payment','payment_cancel','entry','entry_cancel','instrument','instrument_cancel')),
  doc_id TEXT NOT NULL,
  doc_no TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  amount_in TEXT NOT NULL DEFAULT '0.00',
  amount_out TEXT NOT NULL DEFAULT '0.00',
  created_at TEXT NOT NULL
);
INSERT INTO finance_money_moves_next (id, company_id, account_type, account_id, date, doc_type, doc_id, doc_no, description, currency_code, amount_in, amount_out, created_at)
  SELECT id, company_id, account_type, account_id, date, doc_type, doc_id, doc_no, description, currency_code, amount_in, amount_out, created_at FROM finance_money_moves;
DROP TABLE finance_money_moves;
ALTER TABLE finance_money_moves_next RENAME TO finance_money_moves;
CREATE INDEX finance_money_moves_account_ix ON finance_money_moves (company_id, account_type, account_id, date);
