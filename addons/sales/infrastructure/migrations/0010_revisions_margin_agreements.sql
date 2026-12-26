-- Teklif revizyonu (Modül Kitapçığı sales, "Durum makinesi · Teklif"): revizyonlar aynı numarayı taşır,
-- önceki sürüm `superseded` olur. `revised_from_id` bir önceki sürümü gösterir.
ALTER TABLE sales_quotations ADD COLUMN revised_from_id TEXT;
DROP INDEX sales_quotations_number_uq;
CREATE UNIQUE INDEX sales_quotations_number_uq ON sales_quotations (company_id, number, revision);
CREATE INDEX sales_quotations_revised_from_ix ON sales_quotations (company_id, revised_from_id);

-- Belge açıldığında (ya da temsilcisi değiştiğinde) temsilcinin satış ekibi; hedef gerçekleşmesi buna göre sayılır.
ALTER TABLE sales_quotations ADD COLUMN team_id TEXT;
ALTER TABLE sales_orders ADD COLUMN team_id TEXT;

-- Satır iskontosunun geldiği iskonto anlaşmalarının kodları (virgülle); elle girilen iskontoda boştur.
ALTER TABLE sales_quotation_lines ADD COLUMN agreement_codes TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_order_lines ADD COLUMN agreement_codes TEXT NOT NULL DEFAULT '';

-- Sipariş onaylandığında satırın toplam maliyeti (yerel para birimi); bilinmiyorsa boştur.
ALTER TABLE sales_order_lines ADD COLUMN cost_snapshot TEXT;
