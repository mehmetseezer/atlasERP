-- Marka, ürün görselleri ve formüllü fiyat (Modül Kitapçığı product, "Varlıklar").
ALTER TABLE product_templates ADD COLUMN brand_id TEXT REFERENCES product_brands (id);
CREATE INDEX product_templates_brand_ix ON product_templates (company_id, brand_id);

CREATE TABLE product_images (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  template_id TEXT NOT NULL REFERENCES product_templates (id),
  -- platform dosya deposundaki dosya (core_files)
  file_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  -- ilk görsel (en küçük sıra) kapaktır
  sequence INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX product_images_template_ix ON product_images (company_id, template_id, sequence);

-- Formüllü satırda price boş hükmündedir ('0'): fiyat, başka listenin fiyatından ya da maliyetten hesaplanır.
ALTER TABLE product_pricelist_items ADD COLUMN basis TEXT NOT NULL DEFAULT 'fixed' CHECK (basis IN ('fixed', 'list', 'cost'));
ALTER TABLE product_pricelist_items ADD COLUMN base_pricelist_id TEXT REFERENCES product_pricelists (id);
ALTER TABLE product_pricelist_items ADD COLUMN percent TEXT NOT NULL DEFAULT '0';
ALTER TABLE product_pricelist_items ADD COLUMN round_to TEXT NOT NULL DEFAULT '';
