-- Birleştirme (iş kuralı 7, kabul kriteri 4) ve KVKK anonimleştirme (iş kuralı 9, kabul kriteri 6).
ALTER TABLE contacts_partners ADD COLUMN merged_into_id TEXT;
ALTER TABLE contacts_partners ADD COLUMN anonymized_at TEXT;

CREATE TABLE contacts_merge_log (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  kept_partner_id TEXT NOT NULL,
  merged_partner_id TEXT NOT NULL,
  merged_by TEXT NOT NULL,
  merged_at TEXT NOT NULL,
  -- Birleşen kartın birleştirme anındaki özeti (JSON): rapor read model'i ve denetim için.
  snapshot TEXT NOT NULL
);
CREATE INDEX contacts_merge_log_kept_idx ON contacts_merge_log (company_id, kept_partner_id);
CREATE UNIQUE INDEX contacts_merge_log_merged_uq ON contacts_merge_log (company_id, merged_partner_id);
