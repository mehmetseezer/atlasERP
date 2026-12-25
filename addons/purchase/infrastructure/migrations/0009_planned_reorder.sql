-- purchase modülü: ihtiyaç planlamasından (MRP) gelen ikmal önerisi. Planlanan miktarı iş emrinin eksik bildirimi azaltmaz.
ALTER TABLE purchase_reorder_suggestions ADD COLUMN planned INTEGER NOT NULL DEFAULT 0;
