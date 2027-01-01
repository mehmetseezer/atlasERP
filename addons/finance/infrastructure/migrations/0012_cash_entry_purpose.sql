-- finance · Kasa ve banka fişinde paranın karşılığı: vergi, SGK, avans, masraf… (ADR-0071). Boş: şirketin genel karşı hesap kuralı
ALTER TABLE finance_cash_entries ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
-- Ekstre kuralının açacağı fişin karşılığı
ALTER TABLE finance_bank_rules ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
