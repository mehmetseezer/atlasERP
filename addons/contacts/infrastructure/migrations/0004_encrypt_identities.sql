-- TCKN, IBAN, hesap no ve birleştirme özeti uygulamada şifrelenir (Mimari Kitapçık 8.9). Mevcut değerler
-- modül ilk açılışta şifrelenir. national_id_index tam numarayla arama ve mükerrer denetimi için kör indekstir.
ALTER TABLE contacts_partners ADD COLUMN national_id_index TEXT;
DROP INDEX contacts_partners_national_id_idx;
CREATE INDEX contacts_partners_national_id_index_idx ON contacts_partners (company_id, national_id_index);
