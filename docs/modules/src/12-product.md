# product · Ürünler

## Amaç ve kapsam

Satılan, satın alınan, üretilen ve stoklanan her kalemin ana verisidir. Kapsam:

- Ürün şablonu ve varyantlar (beden, renk gibi özelliklerden üretilir).
- Ürün türü: stoklu ürün, sarf malzemesi (stok tutulmaz, gider), hizmet.
- Kategori ağacı, marka, etiket.
- Birimler: stok birimi, satış birimi, alış birimi ve ürüne özel çevrimler (1 koli = 12 adet, 1 adet = 0,25 kg).
- Barkodlar (EAN-13, EAN-8, UPC, Code128, iç barkod), ürün başına çoklu barkod ve ambalaj barkodu.
- Vergi grubu: satış ve alış için varsayılan vergiler, ÖTV listesi, GTİP kodu.
- Fiyat listeleri: satış fiyat listeleri, kademeli fiyat, tarih aralığı, para birimi; liste fiyatı ve maliyet görüntüleme.
- Ürün görselleri, teknik özellikler, ölçü ve ağırlık (sevkiyat için), raf ömrü.
- Lot/seri takip işareti (takibin kendisi `stock`'ta).

## Kapsam dışı

- Stok miktarı, maliyet hesaplama: `stock`. Ürün kartında maliyet yalnızca `stock`'tan gelen bilginin gösterimidir.
- Tedarikçi fiyatları ve tedarikçi ürün kodları: `purchase` (`purchase_supplier_prices`).
- Müşteriye özel fiyat ataması ve iskonto anlaşmaları: `sales`.
- Ürün ağacı (BOM): `manufacturing`.

## Bağımlılıklar

Zorunlu: `base`. Opsiyonel yok; komut vermez, olay dinlemez.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`product_templates`** | Ürün şablonu | `code`, `name`, `description`, `type` (`stockable`, `consumable`, `service`), `category_id`, `brand_id`, `uom_id` (stok birimi), `sale_uom_id`, `purchase_uom_id`, `tax_group_id`, `gtip_code`, `can_be_sold`, `can_be_purchased`, `can_be_manufactured`, `tracking` (`none`, `lot`, `serial`), `shelf_life_days`, `weight`, `volume`, `dimensions`, `image_file_id`, `lifecycle` (`draft`, `active`, `phase_out`, `obsolete`), `is_active` |
| `product_variants` | Satılabilir/stoklanabilir kalem (her şablonda en az bir) | `template_id`, `code` (SKU), `attribute_value_ids`, `name_suffix`, `barcode_primary`, `weight`, `is_active` |
| `product_attributes` | Özellik | `name` (Renk, Beden), `display` (`select`, `color`, `radio`) |
| `product_attribute_values` | Özellik değeri | `attribute_id`, `name`, `code`, `color_hex`, `sequence` |
| `product_template_attributes` | Şablonun kullandığı değerler | `template_id`, `attribute_id`, `value_ids` |
| `product_barcodes` | Barkod | `variant_id`, `barcode`, `type`, `uom_id` (ambalaj), `qty` |
| `product_uom_conversions` | Ürüne özel çevrim | `template_id`, `from_uom_id`, `to_uom_id`, `factor` |
| `product_categories` | Kategori | `code`, `name`, `parent_id`, `default_tax_group_id`, `costing_method` (stock için varsayılan) |
| `product_brands` | Marka | `name` |
| **`product_tax_groups`** | Vergi grubu | `name`, `sale_tax_ids`, `purchase_tax_ids`, `otv_list` (I, II, III, IV veya yok), `withholding_code` |
| **`product_pricelists`** | Fiyat listesi | `name`, `currency_code`, `type` (`sale`), `valid_from`, `valid_to`, `includes_tax`, `priority`, `is_default` |
| `product_pricelist_items` | Fiyat satırı | `pricelist_id`, `applies_to` (`all`, `category`, `template`, `variant`), `target_id`, `min_qty`, `uom_id`, `price` (ölçek 4) veya `formula` (`base_list − %x`, `cost + %y`), `valid_from`, `valid_to` |
| `product_images` | Ek görseller | `template_id`, `file_id`, `sequence` |
| `product_specs` | Teknik özellik | `template_id`, `name`, `value`, `unit` |

## Durum makinesi

Ürün yaşam döngüsü (`lifecycle`): `draft` → (`activate`) → `active` → (`phase_out`) → `phase_out` → (`make_obsolete`) → `obsolete`. Taslak ürün belgede seçilemez; `phase_out` ürün satılabilir ama satın alınamaz (ayar); `obsolete` ürün hiçbir yeni belgede seçilemez.

## İş kuralları

1. Ürün kodu ve varyant kodu (SKU) şirket içinde benzersizdir. Barkod şirket içinde benzersizdir; EAN-13 ve EAN-8 kontrol hanesi doğrulanır.
2. Ürün türü, ürün stok hareketi gördükten sonra değiştirilemez (hizmet ↔ stoklu).
3. Birim çevrimi: satış ve alış birimi, stok birimiyle aynı kategoride değilse ürüne özel çevrim tanımlı olmalıdır.
4. Takip türü (`tracking`) stoklu ürün için geçerlidir; stok hareketi görmüş üründe değiştirilemez.
5. Varyant üretimi özellik değerlerinin kartezyen çarpımıdır; kullanıcı üretilecek kombinasyonları seçer. Hareket görmüş varyant silinemez, pasife alınır.
6. Fiyat listesinden fiyat bulma sırası: varyant > şablon > kategori > tümü; aynı seviyede en yüksek `min_qty` ≤ miktar olan satır; tarih aralığına uyan satır; birden fazla liste varsa `priority`. Bulunamazsa ürünün varsayılan satış fiyatı (varsayılan listedeki `all` satırı) kullanılır.
7. Fiyat KDV dahil listede tanımlanmışsa satır hesabında KDV hariç tutara satır bazında geri çevrilir ve yuvarlama satır bazında yapılır (4.3).
8. GTİP 12 hanedir; ihracat faturası için zorunludur (`edocument` kontrol eder).

## Ekranlar ve menü

Modül seçicide **Ürün bilgileri** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Ürün çalışma alanı (taslak ürünler, eksik bilgili ürünler, fiyatsız ürünler, yeni eklenenler) | Çalışma alanı |
| Ürünler | Ürünler (şablon), Varyantlar, Hizmetler | Liste |
| Ürünler | Ürün kartı | Kayıt: "Genel", "Varyantlar", "Birimler ve barkodlar", "Satış", "Satın alma" (purchase panel), "Stok" (stock panel), "Vergi", "Teknik özellikler", "Görseller", "Ek bilgiler"; bağlam panelinde stok durumu ve son fiyatlar |
| Fiyatlar | Fiyat listeleri, Toplu fiyat güncelleme | Liste, Kayıt |
| Kurulum | Kategoriler, Markalar, Özellikler, Vergi grupları, Ürün ayarları | Liste |

Hızlı filtre alanları: ürün kodu, ad, barkod.

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Sorgu | `GetProduct(variantId)` | Kod, ad, tür, birimler, vergi grubu, takip türü, ağırlık |
| Sorgu | `FindProducts(filter)` | Lookup: kod, ad veya barkod ile başlayan; satılabilir/alınabilir filtresi |
| Sorgu | `GetProductByBarcode(barcode)` | Barkoddan varyant ve ambalaj miktarı |
| Sorgu | `GetSellable(variantId, context)` | Satışta kullanılabilir mi, satış birimi, vergi grubu |
| Sorgu | `GetPurchasable(variantId)` | Alışta kullanılabilir mi, alış birimi |
| Sorgu | `ResolvePrice(variantId, qty, uom, date, pricelistId?, currency)` | Bulunan fiyat, kaynak satır, KDV dahil mi |
| Sorgu | `ConvertProductQuantity(variantId, qty, fromUom, toUom)` | Ürüne özel çevrim dahil |
| Olay | `product.product-created.v1` | variant id, kod, tür |
| Olay | `product.product-updated.v1` | değişen alanlar |
| Olay | `product.price-changed.v1` | liste, varyant, eski/yeni fiyat, geçerlilik (Mimari Kitapçık örneğindeki olay) |
| Olay | `product.lifecycle-changed.v1` | eski/yeni yaşam döngüsü |
| Genişleme noktası | `product.product-panel` | Ürün kartında başka modüllerin paneli |

## İzinler

`product.product.read|create|update|delete|export|import`, `product.pricelist.read|manage`, `product.cost.read` (maliyet alanlarını görme), `product.settings.manage`.

## Ayarlar

Ürün kodu serisi, varyant kodu şablonu (`{kod}-{renk}-{beden}`), varsayılan vergi grubu, varsayılan birim, iç barkod öneki ve üretimi, `phase_out` ürünün satın alınması (izin ver / engelle).

## Raporlar

Ürün listesi (kategori kırılımlı), fiyat listesi çıktısı (PDF/Excel), fiyatı olmayan ürünler, barkodsuz ürünler, fiyat değişiklik geçmişi.

## Bildirimler

Fiyat değişti → satış yöneticisi (ayar); ürün `obsolete` oldu → satın alma ve satış.

## Türkiye'ye özgü

GTİP; ÖTV listeleri ve e-Fatura ÖTV kodları; UN/ECE birim kodları; KDV dahil fiyat listesi (perakende); etiket ve raf fiyat çıktısı için fiyat etiketi yönetmeliği alanları (birim fiyat: kg/lt başına).

## Özel alanlar

Ürün şablonu, varyant, kategori.

## Kabul kriterleri

1. Renk (3) × Beden (4) özelliklerinden seçilen 10 varyant üretilir; kodlar şablona göre oluşur.
2. Hatalı EAN-13 kontrol hanesi reddedilir; aynı barkod iki üründe kullanılamaz.
3. Kademeli fiyat: 1–9 adet 100,00; 10+ adet 90,00; 15 adet için 90,00 döner. Tarih dışı satır dikkate alınmaz.
4. KDV dahil 120,00 TRY liste fiyatı, %20 KDV ile satır tutarı 100,00 + 20,00 olarak hesaplanır.
5. Stok hareketi gören ürünün türü ve takip türü değiştirilemez.
6. `product.cost.read` izni olmayan kullanıcı maliyet alanlarını göremez (sayfada ve JSON yanıtında).

## Sürüm aşamaları

- **MVP:** Şablon, varyant, özellikler, kategori, birim ve çevrim, barkod, vergi grubu, satış fiyat listesi (kademeli, tarihli), yaşam döngüsü, içe/dışa aktarma.
- **v1.1:** Toplu fiyat güncelleme, formüllü fiyat, teknik özellikler, marka.
- **Sonra:** Ürün paketleri (kit), e-ticaret kanal alanları.
