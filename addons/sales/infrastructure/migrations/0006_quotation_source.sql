-- Teklifin açıldığı kayıt (Modül Kitapçığı crm, iş kuralı 6): CRM fırsatının kimliği. Teklif olaylarında
-- opportunityRef olarak taşınır; boşsa teklif doğrudan satıştan açılmıştır.
ALTER TABLE sales_quotations ADD COLUMN source TEXT NOT NULL DEFAULT '';
