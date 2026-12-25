-- Finans faturası olmayan perakende satışın belge verisi (ADR-0033). Alıcının TCKN'sini taşıdığı için uygulamada şifrelenir.
CREATE TABLE edocument_retail_sales (
  -- Belgenin kimliği
  id TEXT PRIMARY KEY REFERENCES edocument_documents (id),
  company_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  cancelled INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX edocument_retail_sales_company_ix ON edocument_retail_sales (company_id);
