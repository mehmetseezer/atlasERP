-- purchase modülü: ithalat dosyası (ADR-0051). Navlun, gümrük ve sigorta gibi masraflar dosyadaki kabul edilmiş
-- mala dağıtılır. Tutarlar yerel para ölçek 2, miktar ve ağırlık ölçek 3.
CREATE TABLE purchase_import_files (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','allocated')),
  transport_no TEXT NOT NULL DEFAULT '',
  declaration_no TEXT NOT NULL DEFAULT '',
  declaration_date TEXT,
  arrival_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  -- Son dağıtımın sonucu
  allocated_at TEXT,
  inventory_value TEXT NOT NULL DEFAULT '0.00',
  variance_value TEXT NOT NULL DEFAULT '0.00',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_import_files_number_uq ON purchase_import_files (company_id, number);
CREATE INDEX purchase_import_files_status_ix ON purchase_import_files (company_id, status);

CREATE TABLE purchase_import_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  file_id TEXT NOT NULL REFERENCES purchase_import_files (id),
  sequence INTEGER NOT NULL,
  order_id TEXT NOT NULL REFERENCES purchase_orders (id),
  order_line_id TEXT NOT NULL REFERENCES purchase_order_lines (id),
  variant_id TEXT NOT NULL,
  qty TEXT NOT NULL,
  -- Satırın toplam brüt ağırlığı (kg)
  weight TEXT,
  -- Dağıtımda: kabulün kaçıncı miktarından başladığı ve düşen pay; geri alma aynı aralığı kullanır
  skip_qty TEXT NOT NULL DEFAULT '0',
  allocated TEXT NOT NULL DEFAULT '0.00'
);
CREATE UNIQUE INDEX purchase_import_lines_line_uq ON purchase_import_lines (company_id, file_id, order_line_id);
CREATE INDEX purchase_import_lines_order_line_ix ON purchase_import_lines (company_id, order_line_id);

CREATE TABLE purchase_import_costs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  file_id TEXT NOT NULL REFERENCES purchase_import_files (id),
  sequence INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('freight','customs','insurance','brokerage','storage','other')),
  basis TEXT NOT NULL CHECK (basis IN ('value','qty','weight')),
  description TEXT NOT NULL DEFAULT '',
  supplier_id TEXT,
  document_no TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  amount TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  amount_local TEXT NOT NULL
);
CREATE INDEX purchase_import_costs_file_ix ON purchase_import_costs (company_id, file_id, sequence);
