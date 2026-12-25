-- pos · Fiş satırı, ödeme, kasa hareketi, PIN ve yönetici onayı (Modül Kitapçığı pos, "Varlıklar"). Kasa ekranı yazar.
CREATE TABLE pos_receipt_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES pos_receipts (id),
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  barcode TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  qty TEXT NOT NULL,
  uom_code TEXT NOT NULL,
  -- KDV dahil birim fiyat
  unit_price TEXT NOT NULL,
  discount_rate TEXT NOT NULL DEFAULT '0',
  -- KDV dahil iskonto tutarı
  discount TEXT NOT NULL DEFAULT '0.00',
  tax_id TEXT NOT NULL,
  -- "1/5"
  tax_rate TEXT NOT NULL,
  net TEXT NOT NULL,
  tax TEXT NOT NULL,
  -- KDV dahil ödenen
  total TEXT NOT NULL,
  -- İadede asıl satır
  original_line_id TEXT NOT NULL DEFAULT '',
  -- Teslim edilen ya da geri alınan lot/seriler: JSON [{ code, qty }]
  lots TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX pos_receipt_lines_receipt_ix ON pos_receipt_lines (company_id, receipt_id, sequence);
CREATE INDEX pos_receipt_lines_original_ix ON pos_receipt_lines (company_id, original_line_id);

CREATE TABLE pos_payments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES pos_receipts (id),
  method TEXT NOT NULL CHECK (method IN ('cash','card','gift')),
  amount TEXT NOT NULL,
  tendered TEXT,
  card_last4 TEXT NOT NULL DEFAULT '',
  auth_code TEXT NOT NULL DEFAULT '',
  gift_card_id TEXT NOT NULL DEFAULT ''
);
CREATE INDEX pos_payments_receipt_ix ON pos_payments (company_id, receipt_id);

CREATE TABLE pos_cash_moves (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  shift_id TEXT NOT NULL REFERENCES pos_shifts (id),
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  amount TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX pos_cash_moves_shift_ix ON pos_cash_moves (company_id, shift_id);

-- PIN özeti; kimliği kasiyer yetkisinindir
CREATE TABLE pos_cashier_pins (
  id TEXT PRIMARY KEY REFERENCES pos_cashiers (id),
  company_id TEXT NOT NULL,
  hash TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX pos_cashier_pins_company_ix ON pos_cashier_pins (company_id);

CREATE TABLE pos_approvals (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES pos_stores (id),
  purpose TEXT NOT NULL CHECK (purpose IN ('discount','return','difference')),
  -- Onaylayan yönetici ve onayı isteyen kasiyer (kullanıcı)
  manager_user_id TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX pos_approvals_store_ix ON pos_approvals (company_id, store_id);

-- Stok hareketi fişle birlikte yapıldı mı; yapılmayanlar vardiya kapanışında toplu düşülür (iş kuralı 3)
ALTER TABLE pos_receipts ADD COLUMN stock_moved INTEGER NOT NULL DEFAULT 0;
-- Kasiyer, kullanıcı listesini görme izni olmadan yöneticilerin adını görür; ad kayıtla birlikte saklanır
ALTER TABLE pos_cashiers ADD COLUMN user_name TEXT NOT NULL DEFAULT '';

-- Bir kasada aynı anda tek açık vardiya (iş kuralı 1)
CREATE UNIQUE INDEX pos_shifts_open_uq ON pos_shifts (company_id, register_id) WHERE status = 'open';
-- Aynı satış ikinci kez kaydedilmez (iş kuralı 8)
CREATE UNIQUE INDEX pos_receipts_uuid_uq ON pos_receipts (company_id, offline_uuid) WHERE offline_uuid <> '';
CREATE INDEX pos_receipts_sold_on_ix ON pos_receipts (company_id, sold_on);
CREATE INDEX pos_receipts_original_ix ON pos_receipts (company_id, original_id);
CREATE UNIQUE INDEX pos_cashiers_store_user_uq ON pos_cashiers (company_id, store_id, user_id);
