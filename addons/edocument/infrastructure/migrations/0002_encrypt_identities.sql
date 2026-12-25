-- Alıcı VKN/TCKN'si, mükellef listesindeki numara ve UBL-TR içeriği uygulamada şifrelenir (ADR-0017). Mevcut değerler
-- modül ilk açılışta şifrelenir. *_index kolonları tam numarayla arama ve teklik için kör indekstir.
ALTER TABLE edocument_documents ADD COLUMN receiver_vkn_index TEXT;
CREATE INDEX edocument_documents_receiver_vkn_index_ix ON edocument_documents (company_id, receiver_vkn_index);

ALTER TABLE edocument_taxpayers ADD COLUMN vkn_index TEXT;
DROP INDEX edocument_taxpayers_uq;
CREATE UNIQUE INDEX edocument_taxpayers_uq ON edocument_taxpayers (company_id, vkn_index);

-- İçerik, belgesiyle aynı kimliği taşır; şifreli kolon kaydın id değerine bağlanır.
ALTER TABLE edocument_contents RENAME COLUMN document_id TO id;
