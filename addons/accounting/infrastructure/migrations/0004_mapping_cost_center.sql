-- accounting modülü: hesap belirleme kuralında masraf merkezi koşulu (iş kuralı 5, bordro). Alt merkezleri de kapsar.
ALTER TABLE accounting_mapping_rules ADD COLUMN cost_center_id TEXT REFERENCES accounting_cost_centers (id);
