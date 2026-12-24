-- finance modülü, üçüncü dilim (Modül Kitapçığı finance, iş kuralı 5): iade faturası satırı, asıl
-- faturanın hangi satırının iade edildiğini tutar; iade edilebilir miktar bu bağdan hesaplanır.
ALTER TABLE finance_invoice_lines ADD COLUMN return_of_line_id TEXT;
CREATE INDEX finance_invoices_return_ix ON finance_invoices (company_id, return_of_invoice_id);
