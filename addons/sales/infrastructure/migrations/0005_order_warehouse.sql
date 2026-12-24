-- Siparişin sevk deposu (Modül Kitapçığı sales, `sales_orders.warehouse_id`). Boşsa sevk emri stock
-- modülünün ana deposundan açılır.
ALTER TABLE sales_orders ADD COLUMN warehouse_id TEXT;
