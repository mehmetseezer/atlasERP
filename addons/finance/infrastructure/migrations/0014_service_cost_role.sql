-- finance modülü (ADR-0075): alış faturası satırında satılan hizmetin maliyeti (nakliyeciye ödenen navlun, taşeron).
CREATE TABLE finance_invoice_lines_next (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  variant_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  uom_code TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  discount_rate TEXT NOT NULL DEFAULT '0/1',
  discount_amount TEXT NOT NULL DEFAULT '0.00',
  net_amount TEXT NOT NULL DEFAULT '0.00',
  tax_amount TEXT NOT NULL DEFAULT '0.00',
  withheld_amount TEXT NOT NULL DEFAULT '0.00',
  -- JSON: vergi kimlikleri
  tax_ids TEXT NOT NULL DEFAULT '[]',
  tax_text TEXT NOT NULL DEFAULT '',
  withholding_code TEXT NOT NULL DEFAULT '',
  exemption_code TEXT NOT NULL DEFAULT '',
  cost_center_id TEXT,
  analytic_tags TEXT NOT NULL DEFAULT '[]',
  account_role TEXT NOT NULL DEFAULT 'goods' CHECK (account_role IN ('goods','service','expense','asset','landed','service_cost')),
  source_module TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  source_line_id TEXT NOT NULL DEFAULT '',
  return_of_line_id TEXT
);
INSERT INTO finance_invoice_lines_next (id, company_id, invoice_id, sequence, variant_id, description, qty, uom_code, unit_price, discount_rate, discount_amount, net_amount, tax_amount, withheld_amount, tax_ids, tax_text, withholding_code, exemption_code, cost_center_id, analytic_tags, account_role, source_module, source_type, source_id, source_line_id, return_of_line_id)
  SELECT id, company_id, invoice_id, sequence, variant_id, description, qty, uom_code, unit_price, discount_rate, discount_amount, net_amount, tax_amount, withheld_amount, tax_ids, tax_text, withholding_code, exemption_code, cost_center_id, analytic_tags, account_role, source_module, source_type, source_id, source_line_id, return_of_line_id FROM finance_invoice_lines;
DROP TABLE finance_invoice_lines;
ALTER TABLE finance_invoice_lines_next RENAME TO finance_invoice_lines;
CREATE INDEX finance_invoice_lines_invoice_ix ON finance_invoice_lines (company_id, invoice_id, sequence);
