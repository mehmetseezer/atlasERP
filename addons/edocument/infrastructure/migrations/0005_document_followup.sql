-- Reddedilen belgede verilen karar: fatura iptal edilmeden kapatılan ret
ALTER TABLE edocument_documents ADD COLUMN resolved_at TEXT NOT NULL DEFAULT '';
ALTER TABLE edocument_documents ADD COLUMN resolution_note TEXT NOT NULL DEFAULT '';
-- Belgenin alıcıya e-postayla son gönderimi
ALTER TABLE edocument_documents ADD COLUMN emailed_at TEXT NOT NULL DEFAULT '';
