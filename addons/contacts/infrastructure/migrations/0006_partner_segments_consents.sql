-- Carinin segmentleri ve KVKK / ticari ileti izin kayıtları (Modül Kitapçığı contacts, v1.1).
CREATE TABLE contacts_partner_segments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL REFERENCES contacts_partners (id),
  segment_id TEXT NOT NULL REFERENCES contacts_segments (id)
);
CREATE UNIQUE INDEX contacts_partner_segments_uq ON contacts_partner_segments (company_id, partner_id, segment_id);
CREATE INDEX contacts_partner_segments_segment_ix ON contacts_partner_segments (company_id, segment_id);

-- Kayıt silinmez ve değişmez: geri alınan izin yeni bir satırdır, geçerli durum son satırdan okunur.
CREATE TABLE contacts_consents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL REFERENCES contacts_partners (id),
  -- boşsa kayıt carinin kendisi içindir
  person_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('disclosure', 'marketing_email', 'marketing_sms', 'marketing_call')),
  granted INTEGER NOT NULL,
  granted_at TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('form', 'web', 'email', 'phone', 'iys', 'other')),
  note TEXT NOT NULL DEFAULT '',
  document_file_id TEXT,
  document_name TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX contacts_consents_partner_ix ON contacts_consents (company_id, partner_id, type, granted_at);
