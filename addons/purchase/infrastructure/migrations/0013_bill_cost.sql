-- purchase modülü (ADR-0070): faturanın kuru ve stok maliyetine yansıtılan birim maliyet (yerel para). Fatura
-- iptal edilince yansıtılan maliyet geri alınır; boşsa fatura maliyeti değiştirmemiştir.
ALTER TABLE purchase_order_moves ADD COLUMN rate TEXT NOT NULL DEFAULT '';
ALTER TABLE purchase_order_moves ADD COLUMN stock_cost TEXT NOT NULL DEFAULT '';
