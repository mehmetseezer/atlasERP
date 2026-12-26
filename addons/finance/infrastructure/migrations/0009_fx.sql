-- finance · Kur farkı kaydı ve dönem sonu değerleme (Modül Kitapçığı finance, iş kuralları 8 ve 9, kabul 5)
-- Kapatmada oluşan fark: cari harekete ve muhasebeye yazılır, istenirse kur farkı faturasına dönüşür.
CREATE TABLE finance_fx_differences (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  date TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  -- Farkın yazıldığı cari hesabı: alıcı ya da satıcı
  partner_role TEXT NOT NULL CHECK (partner_role IN ('customer','supplier')),
  reconciliation_id TEXT NOT NULL,
  -- Kapatılan fatura; iki tahsilat/ödeme birbirini kapattıysa boş
  invoice_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  amount_currency TEXT NOT NULL,
  -- Yerel tutar; pozitif kur farkı geliri, negatif gideri
  amount TEXT NOT NULL,
  -- invoiced: kaydın yerini kesinleşen kur farkı faturası aldı
  status TEXT NOT NULL CHECK (status IN ('posted','invoiced','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX finance_fx_differences_date_ix ON finance_fx_differences (company_id, date);
CREATE INDEX finance_fx_differences_reconciliation_ix ON finance_fx_differences (company_id, reconciliation_id);

CREATE TABLE finance_fx_revaluations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  date TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  rate TEXT NOT NULL,
  gain TEXT NOT NULL,
  loss TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('posted','cancelled')),
  cancel_reason TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX finance_fx_revaluations_date_ix ON finance_fx_revaluations (company_id, currency_code, date);

CREATE TABLE finance_fx_revaluation_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  revaluation_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('customer','supplier','cashbox','bank')),
  -- Cari, kasa ya da banka hesabı
  ref_id TEXT NOT NULL,
  -- İşaretli: varlık pozitif, borç negatif
  amount_currency TEXT NOT NULL,
  carrying TEXT NOT NULL,
  valued TEXT NOT NULL,
  difference TEXT NOT NULL
);
CREATE INDEX finance_fx_revaluation_lines_revaluation_ix ON finance_fx_revaluation_lines (company_id, revaluation_id);
CREATE INDEX finance_fx_revaluation_lines_ref_ix ON finance_fx_revaluation_lines (company_id, ref_id);

-- Hesap hareketinin yerel karşılığı (belge kuruyla); değerlemede hesabın defter değeri buradan toplanır.
ALTER TABLE finance_money_moves ADD COLUMN amount_local TEXT NOT NULL DEFAULT '0.00';
UPDATE finance_money_moves SET amount_local = CASE WHEN amount_in IN ('0','0.00') THEN amount_out ELSE amount_in END WHERE currency_code = 'TRY';
UPDATE finance_money_moves SET amount_local = COALESCE((SELECT p.amount_local FROM finance_payments p WHERE p.id = finance_money_moves.doc_id), '0.00')
  WHERE currency_code <> 'TRY' AND doc_type IN ('payment','payment_cancel');
UPDATE finance_money_moves SET amount_local = COALESCE((SELECT e.amount_local FROM finance_cash_entries e WHERE e.id = finance_money_moves.doc_id), '0.00')
  WHERE currency_code <> 'TRY' AND doc_type IN ('entry','entry_cancel');
UPDATE finance_money_moves SET amount_local = COALESCE((
    SELECT i.amount_local FROM finance_instrument_slip_lines l JOIN finance_instruments i ON i.id = l.instrument_id
    WHERE l.slip_id = finance_money_moves.doc_id AND i.amount IN (finance_money_moves.amount_in, finance_money_moves.amount_out) LIMIT 1), '0.00')
  WHERE currency_code <> 'TRY' AND doc_type IN ('instrument','instrument_cancel');

-- CHECK listesi değiştirilemediği için cari defteri yeni belge türleriyle yeniden oluşturulur; satırlar aynen taşınır.
CREATE TABLE finance_partner_ledger_next (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  -- fx_difference: kapatmada oluşan kur farkı; yalnızca yerel tutarı vardır
  doc_type TEXT NOT NULL CHECK (doc_type IN ('invoice','invoice_cancel','payment','payment_cancel','opening','instrument','instrument_return','instrument_cancel','fx_difference','fx_difference_cancel')),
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
INSERT INTO finance_partner_ledger_next (id, company_id, partner_id, date, due_date, doc_type, doc_id, doc_no, description, debit, credit, currency_code, amount_currency, rate, residual, is_opening, instrument_id, created_at)
  SELECT id, company_id, partner_id, date, due_date, doc_type, doc_id, doc_no, description, debit, credit, currency_code, amount_currency, rate, residual, is_opening, instrument_id, created_at FROM finance_partner_ledger;
DROP TABLE finance_partner_ledger;
ALTER TABLE finance_partner_ledger_next RENAME TO finance_partner_ledger;
CREATE INDEX finance_partner_ledger_partner_ix ON finance_partner_ledger (company_id, partner_id, date);
CREATE INDEX finance_partner_ledger_doc_ix ON finance_partner_ledger (company_id, doc_type, doc_id);
CREATE INDEX finance_partner_ledger_instrument_ix ON finance_partner_ledger (company_id, instrument_id);
