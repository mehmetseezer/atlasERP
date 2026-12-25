-- Şirket banka hesabının IBAN'ı ve hesap numarası ile faturadaki cari vergi bilgisi uygulamada şifrelenir (ADR-0017).
-- Mevcut değerler modül ilk açılışta şifrelenir. iban_index mükerrer IBAN denetimi için kör indekstir.
ALTER TABLE finance_bank_accounts ADD COLUMN iban_index TEXT;
CREATE INDEX finance_bank_accounts_iban_index_ix ON finance_bank_accounts (company_id, iban_index);
