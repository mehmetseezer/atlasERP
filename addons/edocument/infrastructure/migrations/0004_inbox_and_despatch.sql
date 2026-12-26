-- Gelen kutusu ve e-İrsaliye (Modül Kitapçığı edocument, v1.1; ADR-0043).

-- Gelen e-Fatura ve e-İrsaliye. Yanıt (kabul/ret) ile dönüştürme birbirinden bağımsızdır; ayrı kolonlarda durur.
CREATE TABLE edocument_inbox (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('efatura','eirsaliye')),
  -- Gönderenin ETTN'si; aynı belge ikinci kez alınmaz
  uuid TEXT NOT NULL,
  document_no TEXT NOT NULL,
  profile TEXT NOT NULL,
  document_type TEXT NOT NULL,
  -- VKN ya da TCKN; şifreli
  sender_vkn TEXT NOT NULL,
  sender_vkn_index TEXT,
  sender_name TEXT NOT NULL,
  issue_date TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  -- Ödenecek tutar; irsaliyede 0
  total TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('new','converted','ignored')),
  response TEXT NOT NULL DEFAULT '' CHECK (response IN ('','accepted','rejected')),
  -- waiting: yanıt bekliyor, queued: iletiliyor, expired: süre dolduğu için kabul edilmiş sayıldı
  response_state TEXT NOT NULL DEFAULT '' CHECK (response_state IN ('','waiting','queued','sent','failed','expired')),
  response_reason TEXT NOT NULL DEFAULT '',
  -- İrsaliye yanıtında satır miktarları (JSON)
  response_lines TEXT NOT NULL DEFAULT '[]',
  response_deadline TEXT NOT NULL DEFAULT '',
  response_error TEXT NOT NULL DEFAULT '',
  responded_at TEXT NOT NULL DEFAULT '',
  responded_by TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  -- Yanıt süresi uyarısı gönderildi
  reminded INTEGER NOT NULL DEFAULT 0,
  target_type TEXT NOT NULL DEFAULT '' CHECK (target_type IN ('','bill','receipt')),
  target_id TEXT NOT NULL DEFAULT '',
  target_no TEXT NOT NULL DEFAULT '',
  provider_code TEXT NOT NULL,
  provider_environment TEXT NOT NULL CHECK (provider_environment IN ('test','live')),
  provider_ref TEXT NOT NULL,
  received_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX edocument_inbox_uuid_uq ON edocument_inbox (company_id, uuid);
CREATE INDEX edocument_inbox_list_ix ON edocument_inbox (company_id, kind, received_at);
CREATE INDEX edocument_inbox_response_ix ON edocument_inbox (company_id, response_state, response_deadline);
CREATE INDEX edocument_inbox_sender_vkn_index_ix ON edocument_inbox (company_id, sender_vkn_index);

-- Gelen UBL-TR; kimliği belgeninkidir, şifreli
CREATE TABLE edocument_inbox_contents (
  id TEXT PRIMARY KEY REFERENCES edocument_inbox (id),
  company_id TEXT NOT NULL,
  xml TEXT NOT NULL
);
CREATE INDEX edocument_inbox_contents_company_ix ON edocument_inbox_contents (company_id);

-- Tedarikçinin ürün kodu ya da adı → ürün; dönüştürürken seçilen eşleşme sonraki belgede hazır gelir
CREATE TABLE edocument_item_matches (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  -- "k:<ürün kodu>", kodu yoksa "a:<ürün adı>"
  item_key TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX edocument_item_matches_uq ON edocument_item_matches (company_id, partner_id, item_key);

-- e-İrsaliye: transferin numarası (faturadaki irsaliye bilgisi bununla e-İrsaliye numarasına çevrilir)
ALTER TABLE edocument_documents ADD COLUMN source_no TEXT NOT NULL DEFAULT '';
CREATE INDEX edocument_documents_source_no_ix ON edocument_documents (company_id, source_module, source_no);

ALTER TABLE edocument_taxpayers ADD COLUMN is_eirsaliye INTEGER NOT NULL DEFAULT 0;
ALTER TABLE edocument_taxpayers ADD COLUMN eirsaliye_since TEXT NOT NULL DEFAULT '';
ALTER TABLE edocument_taxpayers ADD COLUMN eirsaliye_aliases TEXT NOT NULL DEFAULT '[]';
-- Bu sürümden önceki sorgu e-İrsaliyeyi sormadı; boşsa belge gönderilmeden yeniden sorulur
ALTER TABLE edocument_taxpayers ADD COLUMN eirsaliye_checked_at TEXT NOT NULL DEFAULT '';

ALTER TABLE edocument_settings ADD COLUMN eirsaliye_since TEXT NOT NULL DEFAULT '';
-- Gelen belge bildirimlerinin alıcıları; virgülle ayrılmış kullanıcı kimlikleri
ALTER TABLE edocument_settings ADD COLUMN inbox_user_ids TEXT NOT NULL DEFAULT '';
-- Gelen kutusunun son alınışı ve hatası
ALTER TABLE edocument_settings ADD COLUMN inbox_synced_at TEXT NOT NULL DEFAULT '';
ALTER TABLE edocument_settings ADD COLUMN inbox_error TEXT NOT NULL DEFAULT '';
