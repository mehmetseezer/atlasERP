-- edocument modülü, birinci dilim (Modül Kitapçığı edocument, "Varlıklar"): giden belge, UBL-TR içeriği, durum
-- geçmişi, seriler, mükellef önbelleği, entegratör ve ayarlar. Tutarlar ondalık metin (float yok).
CREATE TABLE edocument_documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('efatura','earsiv','eirsaliye','emustahsil','esmm')),
  -- TEMELFATURA, TICARIFATURA, EARSIVFATURA
  profile TEXT NOT NULL,
  -- SATIS, IADE, TEVKIFAT, ISTISNA, OZELMATRAH, IHRACKAYITLI
  invoice_type TEXT NOT NULL,
  source_module TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  -- Finansta fatura türü: sale, purchase_return
  source_kind TEXT NOT NULL DEFAULT '',
  document_no TEXT NOT NULL,
  -- ETTN: belge oluşurken bir kez üretilir, değişmez (iş kuralı 5)
  uuid TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  receiver_name TEXT NOT NULL,
  receiver_vkn TEXT NOT NULL,
  receiver_alias TEXT NOT NULL DEFAULT '',
  issue_date TEXT NOT NULL,
  issue_time TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  total TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','sending','sent','delivered','accepted','rejected','failed','error','cancel_requested','cancelled')),
  status_detail TEXT NOT NULL DEFAULT '',
  -- Belgeyi gönderen entegratör; durum ve iptal ona sorulur
  provider_code TEXT NOT NULL DEFAULT '',
  provider_environment TEXT NOT NULL DEFAULT 'test' CHECK (provider_environment IN ('test','live')),
  provider_ref TEXT NOT NULL DEFAULT '',
  delivery_method TEXT NOT NULL DEFAULT 'electronic' CHECK (delivery_method IN ('electronic','paper')),
  sent_at TEXT NOT NULL DEFAULT '',
  responded_at TEXT NOT NULL DEFAULT '',
  response TEXT NOT NULL DEFAULT '' CHECK (response IN ('','accepted','rejected')),
  response_reason TEXT NOT NULL DEFAULT '',
  retry_count INTEGER NOT NULL DEFAULT 0,
  -- Faturayı kesinleştiren kullanıcı; hata bildirimi ona gider
  created_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX edocument_documents_source_uq ON edocument_documents (company_id, source_module, source_type, source_id);
CREATE UNIQUE INDEX edocument_documents_no_uq ON edocument_documents (company_id, document_no);
CREATE UNIQUE INDEX edocument_documents_uuid_uq ON edocument_documents (company_id, uuid);
CREATE INDEX edocument_documents_list_ix ON edocument_documents (company_id, kind, issue_date);
CREATE INDEX edocument_documents_status_ix ON edocument_documents (company_id, status);

-- Gönderilen UBL-TR; liste sorgularını ağırlaştırmamak için ayrı tablodadır
CREATE TABLE edocument_contents (
  document_id TEXT PRIMARY KEY REFERENCES edocument_documents (id),
  company_id TEXT NOT NULL,
  xml TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX edocument_contents_company_ix ON edocument_contents (company_id);

CREATE TABLE edocument_status_log (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  document_id TEXT NOT NULL REFERENCES edocument_documents (id),
  at TEXT NOT NULL,
  status TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT ''
);
CREATE INDEX edocument_status_log_document_ix ON edocument_status_log (company_id, document_id, at);

-- Her seri ve yıl için bir satır; yeni yılın satırı ilk faturada 1'den açılır (iş kuralı 4)
CREATE TABLE edocument_series (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('efatura','earsiv','eirsaliye','emustahsil','esmm')),
  prefix TEXT NOT NULL,
  year INTEGER NOT NULL,
  -- Seri açılırken verilen ilk sıra; next_no bundan büyükse seri kullanılmıştır
  start_no INTEGER NOT NULL DEFAULT 1,
  next_no INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX edocument_series_uq ON edocument_series (company_id, prefix, year);
CREATE INDEX edocument_series_kind_ix ON edocument_series (company_id, kind, year);

CREATE TABLE edocument_taxpayers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- VKN ya da TCKN
  vkn TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  -- Alıcı posta kutusu etiketleri (PK), JSON dizi
  aliases TEXT NOT NULL DEFAULT '[]',
  is_efatura INTEGER NOT NULL DEFAULT 0,
  efatura_since TEXT NOT NULL DEFAULT '',
  -- Alıcıya özel fatura senaryosu; boşsa şirket varsayılanı (iş kuralı 2)
  profile TEXT NOT NULL DEFAULT '' CHECK (profile IN ('','TEMELFATURA','TICARIFATURA')),
  -- Hiç sorgulanamadıysa boş
  checked_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX edocument_taxpayers_uq ON edocument_taxpayers (company_id, vkn);

-- Entegratör ve ortam başına bir satır; yeni belgeler etkin olandan gider, diğerlerinin ayarı saklanır.
-- Şifreler burada tutulmaz; gizli değer kasasındaki ad öneki credentials_ref ile gösterilir (iş kuralı 14)
CREATE TABLE edocument_providers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  provider_code TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'test' CHECK (environment IN ('test','live')),
  -- Entegratörün istediği, gizli olmayan alanlar (JSON nesne)
  settings TEXT NOT NULL DEFAULT '{}',
  credentials_ref TEXT NOT NULL DEFAULT '',
  sender_alias TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 0,
  -- Son bağlantı sınaması
  test_status TEXT NOT NULL DEFAULT '' CHECK (test_status IN ('','running','ok','failed')),
  test_message TEXT NOT NULL DEFAULT '',
  tested_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX edocument_providers_uq ON edocument_providers (company_id, provider_code, environment);
CREATE UNIQUE INDEX edocument_providers_active_uq ON edocument_providers (company_id) WHERE is_active = 1;

-- Şirket başına tek satır; satır yoksa e-Belge kapalıdır
CREATE TABLE edocument_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- Kullanıma başlama tarihleri; boşsa kapalı
  efatura_since TEXT NOT NULL DEFAULT '',
  earsiv_since TEXT NOT NULL DEFAULT '',
  default_profile TEXT NOT NULL DEFAULT 'TEMELFATURA' CHECK (default_profile IN ('TEMELFATURA','TICARIFATURA')),
  earsiv_delivery TEXT NOT NULL DEFAULT 'electronic' CHECK (earsiv_delivery IN ('electronic','paper')),
  auto_send INTEGER NOT NULL DEFAULT 1,
  taxpayer_cache_hours INTEGER NOT NULL DEFAULT 24,
  -- Gönderici adresinin UBL-TR'de zorunlu il ve ilçesi; şirket kartında adres tek metindir
  sender_city TEXT NOT NULL DEFAULT '',
  sender_district TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX edocument_settings_uq ON edocument_settings (company_id);
