-- assets · Amortisman tablosu ve iş kurallarının benzersizlikleri (elle yazıldı)
CREATE TABLE assets_depreciation_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets_assets (id),
  period TEXT NOT NULL,
  amount TEXT NOT NULL,
  accumulated TEXT NOT NULL,
  book_value TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','posted')),
  -- Satırı kesinleştiren çalıştırma ya da elden çıkarma
  run_id TEXT REFERENCES assets_depreciation_runs (id),
  disposal_id TEXT REFERENCES assets_disposals (id)
);
CREATE UNIQUE INDEX assets_depreciation_lines_period_uq ON assets_depreciation_lines (company_id, asset_id, period);
CREATE INDEX assets_depreciation_lines_status_ix ON assets_depreciation_lines (company_id, status, period);
CREATE INDEX assets_depreciation_lines_run_id_ix ON assets_depreciation_lines (company_id, run_id);
-- Bir dönemin tek çalıştırması olur (iş kuralı 6)
CREATE UNIQUE INDEX assets_depreciation_runs_period_uq ON assets_depreciation_runs (company_id, period);
-- Bir fatura satırı bir kez düşer (iş kuralı 8)
CREATE UNIQUE INDEX assets_pending_acquisitions_line_uq ON assets_pending_acquisitions (company_id, invoice_line_id);
