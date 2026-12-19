-- stock · ikinci dilim: transfer emri, stok hareketi, quants, lot/seri ve maliyet
-- (Modül Kitapçığı stock, "Varlıklar"). Miktarlar ölçek 3, birim maliyet ölçek 4, tutar ölçek 2;
-- ondalıklar metin olarak tutulur.

CREATE TABLE stock_transfers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('receipt', 'delivery', 'internal', 'return_in', 'return_out', 'production_in', 'production_out')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'waiting', 'ready', 'done', 'cancelled')),
  warehouse_id TEXT NOT NULL,
  from_location_id TEXT NOT NULL,
  to_location_id TEXT NOT NULL,
  partner_id TEXT,
  delivery_address TEXT NOT NULL DEFAULT '',
  scheduled_date TEXT NOT NULL,
  done_date TEXT,
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  source_no TEXT NOT NULL DEFAULT '',
  -- e-İrsaliye alanları (kitapçık "Türkiye'ye özgü")
  carrier TEXT NOT NULL DEFAULT '',
  carrier_tax_id TEXT NOT NULL DEFAULT '',
  vehicle_plate TEXT NOT NULL DEFAULT '',
  trailer_plate TEXT NOT NULL DEFAULT '',
  driver_name TEXT NOT NULL DEFAULT '',
  driver_national_id TEXT NOT NULL DEFAULT '',
  backorder_of_id TEXT,
  return_of_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_transfers_number_uq ON stock_transfers (company_id, number);
CREATE INDEX stock_transfers_status ON stock_transfers (company_id, type, status);
CREATE INDEX stock_transfers_source ON stock_transfers (company_id, source_type, source_id);

CREATE TABLE stock_transfer_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  transfer_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  -- Satırın birimi stok birimidir (birim çevrimi kaynak belgede yapılır).
  uom_code TEXT NOT NULL,
  qty_demand TEXT NOT NULL,
  qty_done TEXT NOT NULL DEFAULT '0.000',
  from_location_id TEXT NOT NULL,
  to_location_id TEXT NOT NULL,
  source_line_id TEXT NOT NULL DEFAULT '',
  -- Mal kabulde giriş maliyeti (ölçek 4); boşsa güncel maliyet
  unit_cost TEXT,
  -- İade satırında asıl satır
  return_of_line_id TEXT
);
CREATE INDEX stock_transfer_lines_transfer ON stock_transfer_lines (company_id, transfer_id);

CREATE TABLE stock_lots (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  is_serial INTEGER NOT NULL DEFAULT 0,
  expiry_date TEXT,
  production_date TEXT,
  supplier_lot TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_lots_code_uq ON stock_lots (company_id, variant_id, code);

-- Değişmez kayıt (iş kuralı 2): güncellenmez, silinmez; düzeltme ters hareketle yapılır.
CREATE TABLE stock_moves (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  qty TEXT NOT NULL,
  from_location_id TEXT NOT NULL,
  to_location_id TEXT NOT NULL,
  lot_id TEXT,
  date TEXT NOT NULL,
  transfer_id TEXT,
  transfer_line_id TEXT,
  unit_cost TEXT NOT NULL,
  value TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX stock_moves_variant ON stock_moves (company_id, variant_id, date);
CREATE INDEX stock_moves_transfer ON stock_moves (company_id, transfer_id);

-- Hareketlerden türetilir (iş kuralı 1); doğrudan yazılmaz.
CREATE TABLE stock_quants (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  lot_id TEXT,
  qty TEXT NOT NULL,
  reserved_qty TEXT NOT NULL DEFAULT '0.000',
  updated_at TEXT NOT NULL
);
CREATE INDEX stock_quants_variant ON stock_quants (company_id, variant_id, location_id);
CREATE INDEX stock_quants_location ON stock_quants (company_id, location_id);

CREATE TABLE stock_average_costs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  -- Maliyet bazı depo ise depo; şirket ise boş metin
  warehouse_id TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL CHECK (method IN ('average', 'fifo')),
  qty TEXT NOT NULL,
  avg_cost TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_average_costs_uq ON stock_average_costs (company_id, variant_id, warehouse_id);

CREATE TABLE stock_cost_layers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL DEFAULT '',
  move_id TEXT NOT NULL,
  qty_remaining TEXT NOT NULL,
  unit_cost TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX stock_cost_layers_variant ON stock_cost_layers (company_id, variant_id, warehouse_id, created_at);

-- Muhasebeye giden değerleme kaydı; accounting `stock.valuation-posted.v1` olayını dinler.
CREATE TABLE stock_valuations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  move_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  qty TEXT NOT NULL,
  value TEXT NOT NULL,
  account_role TEXT NOT NULL CHECK (account_role IN ('inventory', 'cogs', 'variance', 'scrap')),
  posted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX stock_valuations_move ON stock_valuations (company_id, move_id);
