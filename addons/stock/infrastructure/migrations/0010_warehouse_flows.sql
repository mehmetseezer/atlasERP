-- stock · Adımlı sevk ve kabul, koliler, dönem kilidi (elle yazıldı, ADR-0042).
-- Emir açıldığındaki adım sayısı: depo ayarı sonradan değişse de süren emrin akışı değişmez.
ALTER TABLE stock_transfers ADD COLUMN steps INTEGER NOT NULL DEFAULT 1;
-- Sevkte '' | picked | packed; kabulden doğan iç transferde inspect | putaway
ALTER TABLE stock_transfers ADD COLUMN stage TEXT NOT NULL DEFAULT '';
-- Yerleştirme ve kontrol emrinin mal kabulü
ALTER TABLE stock_transfers ADD COLUMN origin_transfer_id TEXT;
-- Sevk alanına toplanan miktar (satırın biriminde)
ALTER TABLE stock_transfer_lines ADD COLUMN qty_picked TEXT NOT NULL DEFAULT '0.000';
-- Kontrol bittikten sonra malın yerleşeceği lokasyon
ALTER TABLE stock_transfer_lines ADD COLUMN final_location_id TEXT;

CREATE TABLE stock_packages (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  transfer_id TEXT NOT NULL,
  number TEXT NOT NULL,
  -- Kilogram, ölçek 3; boş olabilir
  weight TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_packages_number_uq ON stock_packages (company_id, number);
CREATE INDEX stock_packages_transfer ON stock_packages (company_id, transfer_id);

CREATE TABLE stock_package_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  transfer_id TEXT NOT NULL,
  transfer_line_id TEXT NOT NULL,
  -- Satırın biriminde
  qty TEXT NOT NULL
);
CREATE INDEX stock_package_lines_package ON stock_package_lines (company_id, package_id);
CREATE INDEX stock_package_lines_transfer ON stock_package_lines (company_id, transfer_id);

-- Kilitli ay ve öncesine stok hareketi yazılamaz; maliyet kapanışından bağımsızdır ve geri açılabilir.
CREATE TABLE stock_period_locks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- YYYY-AA
  period TEXT NOT NULL,
  locked_by TEXT,
  locked_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_period_locks_period ON stock_period_locks (company_id, period);
