-- example_notes: company kapsamlı (PDF 7.6). ULID TEXT kimlik, ISO-8601 TEXT tarih (PDF 7.3).
CREATE TABLE example_notes (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX example_notes_company_idx ON example_notes (company_id, id);
