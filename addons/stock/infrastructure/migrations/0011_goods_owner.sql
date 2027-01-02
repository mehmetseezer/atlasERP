-- stock · Mal sahibi (elle yazıldı, ADR-0074). Boşsa mal şirketindir; doluysa carinindir: depoda durur, değerlenmez, satılamaz.
ALTER TABLE stock_transfers ADD COLUMN owner_id TEXT;
ALTER TABLE stock_moves ADD COLUMN owner_id TEXT;
ALTER TABLE stock_quants ADD COLUMN owner_id TEXT;
ALTER TABLE stock_reservations ADD COLUMN owner_id TEXT;
ALTER TABLE stock_count_lines ADD COLUMN owner_id TEXT;
CREATE INDEX stock_quants_owner ON stock_quants (company_id, owner_id);
