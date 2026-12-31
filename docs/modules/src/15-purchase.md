# purchase · Satın alma

## Amaç ve kapsam

İhtiyacın doğmasından tedarikçiye siparişe, mal kabule ve faturanın sipariş ve kabulle eşleştirilmesine kadar satın alma sürecini yönetir. Kapsam:

- Satın alma talebi (çalışan veya sistem önerisi), talep onayı.
- Teklif isteği (RFQ): birden fazla tedarikçiye gönderim, teklif girişi, karşılaştırma tablosu, kazanan seçimi.
- Satın alma siparişi: fiyat, iskonto, vergi, teslim tarihi, kısmi kabul ve fatura takibi.
- Çerçeve sözleşme: tedarikçiyle dönemsel fiyat/miktar anlaşması, sözleşmeden sipariş çekme.
- Tedarikçi fiyat listesi ve tedarikçi ürün kodu.
- Üçlü eşleştirme: sipariş – mal kabul – fatura; tolerans ve fark onayı.
- Satın alma iadesi.
- İkmal önerilerini (stock) siparişe dönüştürme.
- Tedarikçi değerlendirme (zamanında teslim, kalite, fiyat).

## Kapsam dışı

- Alış faturasının kaydı ve ödemesi: `finance`.
- Mal kabulün fiziksel işlenmesi: `stock`. Kalite muayenesi: `quality`.
- Masraf (personel harcaması): v1.1'de `hr` masraf talebi.

## Bağımlılıklar

Zorunlu: `base`, `contacts`, `product`. Opsiyonel: `stock`, `finance`. Komut verdiği: `stock` (`CreateReceiptOrder`, `CreateDeliveryOrder` iade için, `CancelTransferBySource`, `AdjustReceiptCost`), `finance` (`CreateVendorBillDraft`). Dinlediği olaylar: `stock.receipt-done.v1`, `stock.return-shipped.v1`, `stock.transfer-cancelled.v1` (iade emri), `stock.subcontract-changed.v1` (fason hizmet siparişi, ADR-0020), `stock.reorder-suggested.v1`, `finance.invoice-posted.v1` (satıcı faturası: faturalanan miktar ve fiyat farkı), `finance.invoice-cancelled.v1`.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`purchase_requisitions`** | Satın alma talebi | `number`, `requested_by`, `department_id`, `cost_center_id`, `needed_by`, `reason`, `source` (`manual`, `reorder`, `api`); ikmal önerisinin kökeni (satış, iş emri, bakım) `origin_ref` alanında |
| `purchase_requisition_lines` | Talep satırı | `variant_id` veya `description` (katalog dışı), `qty`, `uom_id`, `estimated_price`, `suggested_supplier_id`, `rfq_line_id`, `order_line_id` |
| **`purchase_rfqs`** | Teklif isteği | `number`, `supplier_ids`, `deadline`, `currency_code`, `terms_text` |
| `purchase_rfq_lines` | RFQ satırı | `rfq_id`, `variant_id`, `qty`, `uom_id`, `requisition_line_ids` |
| `purchase_bids` | Tedarikçi teklifi | `rfq_id`, `supplier_id`, `received_at`, `valid_until`, `currency_code`, `payment_term_id`, `lead_days`, `notes`, `is_winner` |
| `purchase_bid_lines` | Teklif satırı | `bid_id`, `rfq_line_id`, `unit_price`, `discount`, `qty_offered`, `lead_days` |
| **`purchase_orders`** | Sipariş | `number`, `supplier_id`, `contact_person_id`, `order_date`, `expected_date`, `currency_code`, `rate`, `payment_term_id`, `incoterm`, `warehouse_id`, `buyer_user_id`, `agreement_id`, `rfq_id`, `subtotal`, `discount_total`, `tax_total`, `total`, `total_local`, `receipt_status`, `bill_status`, `supplier_ref` |
| `purchase_order_lines` | Sipariş satırı | `variant_id`, `supplier_product_code`, `description`, `qty_ordered`, `qty_received`, `qty_billed`, `qty_returned`, `uom_id`, `unit_price`, `discount`, `tax_ids`, `withholding_code`, `expected_date`, `requisition_line_id`, `cost_center_id` |
| **`purchase_agreements`** | Çerçeve sözleşme | `number`, `supplier_id`, `type` (`price`, `quantity`), `valid_from`, `valid_to`, `currency_code`, `status` |
| `purchase_agreement_lines` | Sözleşme satırı | `variant_id`, `unit_price`, `qty_committed`, `qty_ordered` |
| `purchase_supplier_prices` | Tedarikçi fiyatı | `supplier_id`, `variant_id`, `supplier_product_code`, `supplier_product_name`, `min_qty`, `unit_price`, `currency_code`, `lead_days`, `valid_from`, `valid_to`, `is_preferred` |
| `purchase_match_exceptions` | Eşleştirme farkı | `order_line_id`, `bill_line_ref`, `type` (`price`, `qty`), `expected`, `actual`, `status` (`open`, `accepted`, `rejected`), `resolved_by` |
| **`purchase_returns`** | İade | `number`, `order_id`, `supplier_id`, `reason`, `lines` |
| `purchase_supplier_scores` | Değerlendirme (read model) | `supplier_id`, `period`, `on_time_rate`, `quality_reject_rate`, `price_variance` |

## Durum makinesi

Talep: `draft` → `submitted` → (onay) `approved` · `rejected` → satırlar RFQ veya siparişe aktarıldıkça `in_progress` → `done` · `cancelled`.

RFQ: `draft` → `sent` → `bids_received` → `awarded` (kazanan teklif seçilir, sipariş oluşur) · `cancelled`.

Sipariş:

| Durum | Geçiş |
|---|---|
| `draft` | `ConfirmPurchaseOrder` → onay kuralı varsa `pending_approval`, değilse `confirmed` |
| `pending_approval` | onay → `confirmed` · ret → `draft` |
| `confirmed` | `SendPurchaseOrder` (e-posta/PDF) bilgi amaçlı; kabul ve fatura tamamlanınca `done` · `CancelPurchaseOrder` (kabul/fatura yoksa) → `cancelled` · `ClosePurchaseOrder` → `done` |

## İş kuralları

1. Varsayılan fiyat: tedarikçi fiyatı (`is_preferred`, miktar ve tarihe uyan) → çerçeve sözleşme fiyatı → son alış fiyatı. Sözleşme varsa sözleşme fiyatı önceliklidir.
2. Talep onayı `base` onay motoruyla; bütçe/masraf merkezi koşulu kullanılabilir.
3. RFQ karşılaştırma tablosu birim fiyatı yerel para birimine çevirerek, teslim süresini ve ödeme koşulunu yan yana gösterir; en düşük fiyat vurgulanır ama seçim kullanıcıdadır ve gerekçe ister (en düşük seçilmediyse).
4. Sipariş onaylanınca `stock` kuruluysa mal kabul emri oluşturulur.
5. Kabul edilen miktar sipariş miktarını tolerans (%x) dışında aşamaz.
6. Üçlü eşleştirme: satıcı faturası satırı sipariş satırına bağlanır. Faturalanan miktar ≤ kabul edilen miktar (kabul politikası) veya ≤ sipariş miktarı (sipariş politikası, hizmet). Fiyat farkı tolerans (% veya tutar) içindeyse otomatik kabul; dışındaysa `purchase_match_exceptions` kaydı açılır ve fatura ödeme blokesi için `finance`'a bilgi verilir (`finance` fatura ekranında purchase paneli). Malın maliyeti faturadaki tutardır: tolerans içindeki fiyat farkı ve dövizli faturanın kur farkı fatura gelince, tolerans dışındaki fark kabul edilince stok maliyetine `AdjustReceiptCost` ile yansır; fatura iptal edilirse geri alınır (ADR-0070). Yansıtılan fark yalnızca faturanın kapsadığı kabul miktarına yazılır. Faturası gelmeden iade edilen mal faturalanacak miktardan düşer. Tamamlanmış siparişin faturası iptal edilirse sipariş yeniden açılır.
7. Çerçeve sözleşmede çekilen miktar, taahhüt miktarını aştığında uyarı; süresi dolan sözleşmeden sipariş çekilemez.
8. İade, kabul edilmiş miktar kadar yapılabilir; karantinadaki mal da iade edilebilir. Kabul belgesinden stokta yapılan iade siparişe işlenir, stokta iptal edilen iade emri iadeyi de iptal eder (ADR-0039). Kabul emri kalmayan siparişte emir yeniden açılır; satıcıdan iade faturası beklenir veya alıcı iade faturası kesilir (finance).
9. Tedarikçinin risk durumu `blocked` ise sipariş onaylanamaz.
10. İkmal önerisi (`stock.reorder-suggested.v1`) talep veya doğrudan taslak sipariş olarak açılır (ayar); aynı varyant ve depo için açık öneri varsa miktar güncellenir, yeni kayıt açılmaz.

## Ekranlar ve menü

Modül seçicide **Satın alma** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Satın alma çalışma alanı (onayımı bekleyen talepler, geciken teslimatlar, eşleştirme farkları, süresi dolan sözleşmeler, ikmal önerileri) | Çalışma alanı |
| Talepler | Satın alma talepleri, İkmal önerileri | Liste, Kayıt |
| Teklifler | Teklif istekleri, Teklif karşılaştırma | Liste, Kayıt |
| Siparişler | Satın alma siparişleri, İadeler | Liste, Kayıt (bağlam paneli: tedarikçi puanı, son alış fiyatları, kabul durumu) |
| Sözleşmeler | Çerçeve sözleşmeler | Liste, Kayıt |
| Eşleştirme | Eşleştirme farkları | Liste |
| Ana veriler | Tedarikçiler (contacts görünümü), Tedarikçi fiyatları | Liste |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Satın alma parametreleri, Toleranslar | Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `CreatePurchaseRequisition(source, lines)` | purchase'a bağımlı modüller ve dış entegrasyonlar kullanır. manufacturing ve maintenance purchase'a bağımlı değildir; onların malzeme ihtiyacı `stock.reorder-suggested.v1` olayıyla gelir |
| Komut | `ConfirmPurchaseOrder`, `CancelPurchaseOrder` | |
| Sorgu | `GetPurchaseOrder(id)`, `GetOpenPurchaseQty(variantId, warehouseId)` | stock ikmal hesabı "gelecek" miktarı için bu sorguyu kullanmaz (bağımlılık yönü); gelecek miktar stoktaki açık kabul emirlerinden okunur |
| Sorgu | `GetSupplierPrice(supplierId, variantId, qty, date)` | |
| Olay | `purchase.order-confirmed.v1` | sipariş, tedarikçi, satırlar, beklenen tarih |
| Olay | `purchase.order-cancelled.v1` | |
| Olay | `purchase.match-exception-opened.v1`, `purchase.match-exception-resolved.v1` | finance ödeme blokesi paneli için |
| Olay | `purchase.requisition-approved.v1` | |
| Genişleme noktası | `purchase.order-panel` | Sipariş ekranında başka modüllerin paneli |

## İzinler

`purchase.requisition.read|create|update|submit|approve`, `purchase.rfq.read|create|award`, `purchase.order.read|create|update|delete|confirm|cancel|close|export`, `purchase.agreement.read|manage`, `purchase.supplier-price.read|manage`, `purchase.match.resolve`, `purchase.return.read|create`, `purchase.report`, `purchase.settings.manage`. Kayıt kuralları: "kendi talepleri", "kendi departmanının talepleri", "kendi siparişleri" (`buyer_user_id`).

## Ayarlar

Mal kabul emri oluşturma anı, kabul toleransı, fiyat toleransı (% ve tutar), fatura politikası varsayılanı, ikmal önerisinin talep mi sipariş mi açacağı, RFQ'da en az tedarikçi sayısı (tutar eşiğine göre), gerekçe zorunluluğu.

## Raporlar

Satın alma özeti (tedarikçi, ürün, kategori, alıcı), açık siparişler ve geciken teslimatlar, fiyat değişim analizi, tedarikçi performansı, eşleştirme farkları, talep–sipariş süreleri, sözleşme kullanım oranı.

## Bildirimler

Talep onaya düştü → onaylayıcı; talep onaylandı/reddedildi → talep eden; teslimat gecikti → alıcı; eşleştirme farkı → alıcı ve finans; sözleşme bitiyor (30 gün kala) → alıcı.

## Türkiye'ye özgü

Tevkifatlı alış (alıcı tevkifatı uygular); ithalat (gümrük beyannamesi bilgileri ve ithalat KDV'si finance/accounting'de); e-Fatura ile gelen satıcı faturasının siparişle eşleştirilmesi (`edocument` gelen kutusu → `finance` taslak fatura → purchase eşleştirme).

## Özel alanlar

Talep, sipariş, sipariş satırı, çerçeve sözleşme.

## Kabul kriterleri

1. Tedarikçi fiyatı, sözleşme fiyatı ve son alış fiyatı sırası doğru uygulanır.
2. Üç tedarikçili RFQ'da teklifler yerel paraya çevrilip karşılaştırılır; en düşük olmayan seçilince gerekçe istenir.
3. 100 adet sipariş, 60 kabul, 60 fatura: `receipt_status = partial`, `qty_billed = 60`.
4. Sipariş fiyatı 10,00, fatura 10,40, tolerans %2: eşleştirme farkı açılır; kabul edilince stok maliyeti düzeltilir.
5. İkmal önerisi aynı varyant ve depo için ikinci kez gelirse yeni talep açılmaz, miktar güncellenir.
6. Bloke tedarikçiye sipariş onaylanamaz.

## Sürüm aşamaları

- **MVP:** Talep (onaylı), sipariş, tedarikçi fiyatı, mal kabul ve fatura komutları, kısmi kabul/fatura takibi, üçlü eşleştirme (fiyat ve miktar toleransı), iade.
- **v1.1:** RFQ ve karşılaştırma, çerçeve sözleşme, ikmal önerilerinden sipariş, tedarikçi değerlendirme.
- **Sonra:** Tedarikçi portalı, ihale (e-ihale), ithalat dosyası ve maliyet dağıtımı (navlun, gümrük).
