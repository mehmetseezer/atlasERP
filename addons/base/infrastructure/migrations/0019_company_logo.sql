-- Şirket logosu: base modülünün dosya deposundaki dosya; boşsa logo yoktur.
ALTER TABLE base_companies ADD COLUMN logo_file_id TEXT NOT NULL DEFAULT '';
