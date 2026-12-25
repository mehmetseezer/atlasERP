-- manufacturing · Atölye ekranında kartla tanınan operatör (elle yazıldı, ADR-0019)
ALTER TABLE manufacturing_wo_operations ADD COLUMN operator_id TEXT REFERENCES manufacturing_operators (id);
ALTER TABLE manufacturing_wo_reports ADD COLUMN operator_id TEXT REFERENCES manufacturing_operators (id);
