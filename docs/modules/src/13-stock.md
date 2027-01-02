# stock · Stok ve depo

## Amaç ve kapsam

Fiziksel malın nerede, ne kadar ve hangi maliyetle bulunduğunu yönetir. Kapsam:

- Depo ve lokasyon (raf, göz) ağacı; sanal lokasyonlar (tedarikçi, müşteri, üretim, fire, sayım farkı, transit).
- Stok hareketi: her miktar değişimi kaynaktan hedefe bir harekettir (çift taraflı stok kaydı).
- Transfer emirleri: mal kabul, sevk, depolar arası transfer, iç transfer; tek adımlı ve iki/üç adımlı akış (toplama → paketleme → sevk).
- Rezervasyon ve kullanılabilir miktar.
- Lot ve seri numarası, son kullanma tarihi, FEFO.
- Stok sayımı (tam ve döngüsel), sayım farkı.
- Yeniden sipariş noktası ve minimum/maksimum kuralları (satın alma veya üretim önerisi).
- Maliyetlendirme: hareketli ağırlıklı ortalama, FIFO, standart maliyet; stok değerleme ve maliyet kapanışı.
- Karantina ve bloke stok (quality ile).

## Kapsam dışı

- Satış siparişi, satın alma siparişi: `sales`, `purchase`. Bu modüller stoka komut verir.
- İrsaliyenin GİB'e gönderilmesi: `edocument` (stok, sevk tamamlanınca olay yayınlar).
- Muhasebe fişi: `accounting`, `stock.valuation-posted.v1` olayını dinler.

## Bağımlılıklar

Zorunlu: `base`, `product`. Opsiyonel: `contacts` (sevk adresi ve cari bilgisi göstermek için). Komut vermez; olay dinlemez. Üst modüller (sales, purchase, manufacturing, quality, maintenance, pos) stoka komut verir.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`stock_warehouses`** | Depo | `code`, `name`, `branch_id`, `address`, `type` (`main`, `store`, `transit`, `consignment`), `delivery_steps` (1, 2, 3), `receipt_steps` (1, 2, 3), `manager_user_id`, `is_active` |
| `stock_locations` | Lokasyon | `warehouse_id`, `code`, `name`, `parent_id`, `usage` (`internal`, `supplier`, `customer`, `production`, `scrap`, `inventory_loss`, `transit`, `quarantine`), `is_blocked`, `barcode` |
| **`stock_transfers`** | Transfer emri | `type` (`receipt`, `delivery`, `internal`, `return_in`, `return_out`, `production_in`, `production_out`), `warehouse_id`, `from_location_id`, `to_location_id`, `partner_id`, `delivery_address`, `scheduled_date`, `done_date`, `source_type`, `source_id`, `source_no`, `carrier`, `vehicle_plate`, `driver_name`, `driver_national_id`, `backorder_of_id`, `owner_id` (malın sahibi cari; boşsa şirketin malı), `document_no`, `document_date` (gelen irsaliye), `notes` |
| `stock_transfer_lines` | Transfer satırı | `transfer_id`, `variant_id`, `uom_id`, `qty_demand`, `qty_done`, `from_location_id`, `to_location_id`, `source_line_id` |
| **`stock_moves`** | Stok hareketi (değişmez kayıt) | `variant_id`, `qty` (stok biriminde, her zaman pozitif), `from_location_id`, `to_location_id`, `lot_id`, `date`, `transfer_line_id`, `unit_cost` (ölçek 4), `value`, `reason`, `owner_id` |
| `stock_quants` | Lokasyon bazında anlık miktar (hareketlerden türetilir, okuma için) | `variant_id`, `location_id`, `lot_id`, `owner_id`, `qty`, `reserved_qty` |
| `stock_lots` | Lot / seri | `variant_id`, `code`, `expiry_date`, `production_date`, `supplier_lot`, `is_serial` |
| `stock_reservations` | Rezervasyon | `variant_id`, `warehouse_id`, `location_id`, `lot_id`, `qty`, `source_type`, `source_line_id`, `status` |
| **`stock_counts`** | Sayım | `warehouse_id`, `location_ids`, `type` (`full`, `cycle`, `product`), `count_date`, `freeze` (sayım sırasında hareket engeli) |
| **`stock_adjustments`** | Fire ve düzeltme fişi (ADR-0077) | `number`, `warehouse_id`, `reason` (`damaged`, `expired`, `sample`, `lost`, `found`), `date`, `status` (`draft`, `submitted`, `done`, `cancelled`), `return_note`, `created_by`, `approved_by` |
| `stock_adjustment_lines` | Fiş satırı | `adjustment_id`, `variant_id`, `location_id`, `lot_id`, `owner_id`, `qty`, `value` |
| `stock_count_lines` | Sayım satırı | `count_id`, `variant_id`, `location_id`, `lot_id`, `qty_expected`, `qty_counted`, `counted_by` |
| `stock_reorder_rules` | Yeniden sipariş kuralı | `variant_id`, `warehouse_id`, `min_qty`, `max_qty`, `multiple`, `route` (`buy`, `manufacture`), `lead_days` |
| `stock_cost_layers` | FIFO katmanı | `variant_id`, `move_id`, `qty_remaining`, `unit_cost` |
| `stock_average_costs` | Ortalama maliyet | `variant_id`, `warehouse_id` (ayara göre şirket veya depo bazlı), `avg_cost`, `qty`, `updated_at` |
| `stock_valuations` | Değerleme kaydı (muhasebeye giden) | `move_id`, `variant_id`, `qty`, `value`, `account_role` (`inventory`, `cogs`, `variance`, `scrap`), `posted` |
| `stock_period_locks` | Stok dönem kilidi | `period`, `locked_at`, `locked_by` |

## Durum makinesi

Transfer emri:

| Durum | Anlamı | Geçiş komutu |
|---|---|---|
| `draft` | Taslak | `ConfirmTransfer` → `waiting` veya `ready` |
| `waiting` | Stok bekleniyor (yetersiz) | Stok gelince otomatik `ready` |
| `ready` | Rezerve edildi, işlenebilir | `ValidateTransfer` → `done`; kısmi ise kalan miktar için `backorder` belgesi oluşur |
| `done` | Tamamlandı; hareketler oluştu | `ReturnTransfer` ile iade belgesi üretilir (geri alma değil) |
| `cancelled` | İptal; rezervasyon çözüldü | yok |

Depolar arası transfer (ADR-0077): çıkış doğrulanınca mal karşı deponun `YOLDA` lokasyonuna girer ve o depoda `transit` aşamalı teslim alma emri açılır. Gelmeyen mal gönderen depoya geri yazılır ya da kayıp olarak kapanır. Ayar kapalıysa transfer tek adımdır.

Fire ve düzeltme fişi: `draft` → `submitted` (mal fişe ayrılır) → `done` (hareket ve değerleme) · `cancelled`. Onaylayan gerekçesiyle taslağa geri gönderebilir.

Sayım: `draft` → `in_progress` (sayım listesi oluştu, freeze ise hareket engeli) → `review` (fark listesi; seçilen satır yeniden sayıma dönebilir) → `done` (fark hareketleri oluştu) · `cancelled`.

## İş kuralları

1. Stok miktarı yalnızca `stock_moves` ile değişir. `stock_quants` türetilmiş tablodur; doğrudan yazılamaz ve gerektiğinde hareketlerden yeniden hesaplanabilir (tutarlılık komutu).
   Mal sahibi (ADR-0074): carinin emanet malı depoda sahibiyle durur. Değerlemeye, satılabilir miktara, sipariş önerisine ve analiz raporlarına girmez; yalnızca sahibinin sevkinden çıkar ve eksiye düşmez. Kalite planı ve otomatik e-İrsaliye bu mala uygulanmaz.
2. Hareket değiştirilemez ve silinemez. Hata düzeltmesi ters hareketle yapılır.
3. İç lokasyondan çıkış miktarı, o lokasyon ve lot için eldeki miktarı aşamaz. Negatif stok ayarı açılırsa (şirket bazında) eksiye düşmeye izin verilir ve maliyet son bilinen maliyetle alınıp düzeltme kaydı sonradan üretilir. Varsayılan: negatif stok kapalı.
4. Kullanılabilir miktar = eldeki − rezerve − karantina/bloke. Satış ve üretim yalnızca kullanılabilir miktarı görür.
5. Seri takipli üründe her seri numarası bir adettir; aynı seri iki kez stokta olamaz. Lot takipli üründe giriş hareketinde lot zorunludur.
6. FEFO: son kullanma tarihi takip edilen üründe rezervasyon en yakın SKT'li lottan başlar; SKT'si geçmiş lot rezerve edilmez.
7. Maliyetlendirme yöntemi kategori bazında seçilir ve stok hareketi gördükten sonra değiştirilemez (değişiklik dönem başında, değerleme farkı fişiyle yapılır). Hareketli ağırlıklı ortalamada her girişte ortalama yeniden hesaplanır; çıkışlar o anki ortalamayla değerlenir. FIFO'da çıkış en eski katmandan düşer. Türkiye'de LIFO kullanılmaz (seçenek sunulmaz).
8. Alış faturası mal kabulden farklı fiyatla gelirse `purchase` bunu fark eder ve `AdjustReceiptCost` komutunu gönderir (stok finansı bilmez). Fark, kalan stok oranında maliyete, satılmış kısım oranında satılan malın maliyetine dağıtılır ve ek değerleme kaydı üretilir.
9. Kapalı stok dönemine (maliyet kapanışı yapılmış son aya ve öncesine) tarihli hareket oluşturulamaz. Muhasebe kuruluysa kilitli muhasebe dönemi de engeldir (`stock.can-move-on-date`, ADR-0034).
10. Sevk tamamlandığında (`delivery`, `done`) olay yayınlanır; irsaliye bilgileri (araç plakası, sürücü) e-İrsaliye için transferde tutulur.
11. Sayım freeze ise sayım süresince ilgili lokasyonlarda hareket engellenir; freeze değilse sayım tarihinden sonraki hareketler fark hesabından düşülür.
12. Yeniden sipariş kuralı, kullanılabilir + gelecek (açık alış/üretim) miktar < min olduğunda (max − bu toplam) miktarını `multiple`'a yuvarlayarak öneri üretir; öneri `purchase` veya `manufacturing` tarafından olay ile alınır.

## Ekranlar ve menü

Modül seçicide **Stok yönetimi** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Depo çalışma alanı (ilgilenilecek işler, yola çıkacaklar, gelecek mallar) | Çalışma alanı |
| İşlemler | Mal kabuller, Sevkiyatlar, Depo transferleri, İadeler | Liste, Kayıt (transfer: satırlar, lot/seri girişi, barkodla okutma) |
| İşlemler | Depo işleri (gelecek mal, toplama, paketleme, yola çıkacak, yerleştirme), toplama listesi | Liste, Çıktı |
| Stok | Stok durumu (ürün bazında) ve stok kartı, Lokasyon bazında stok, Lot ve seriler, Stok hareketleri | Liste (salt okuma) |
| Stok | Fire ve düzeltme | Liste, Kayıt |
| Sayım | Sayımlar, Sayım girişi (mobil uyumlu, barkod) | Liste, Kayıt |
| Planlama | Yeniden sipariş kuralları, İkmal önerileri | Liste |
| Değerleme | Stok değerleme, Maliyet kapanışı, Dönem kilitleri | Liste, Kayıt |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Depolar, Lokasyonlar (raf düzeni, raf etiketleri), Stok ayarları | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `CreateDeliveryOrder(source, lines, warehouse, address, date)` | sales, pos, purchase (iade) kullanır; transfer `ready`/`waiting`. `kind: return_out` tedarikçiye iade emri açar, `fromQuarantine` malı karantinadan çıkarır (ADR-0039) |
| Komut | `CreateReceiptOrder(source, lines, warehouse, date)` | purchase, sales (iade) kullanır |
| Komut | `CancelTransferBySource(source)` | Kaynak belge iptalinde |
| Komut | `PickTransfer(id, lines?)`, `UndoPick(id)`, `AddPackage(transferId, lines?, weight?)`, `RemovePackage(id)` | Adımlı sevk (ADR-0043) |
| Komut | `UpdateTransport(id, …)` | Taşıyıcı, araç ve sürücü; tamamlanmış çıkışta da değişir, e-İrsaliye bu bilgiyle düzenlenir |
| Sorgu | `GetWarehouseWork(warehouseId?)`, `GetPickList(ids)` | Gelecek, toplanacak, paketlenecek, yola çıkacak ve yerleştirilecek işler; seçilen emirlerin raf sırasıyla listesi |
| Komut | `ReturnFromTransit(id)`, `WriteOffTransit(id)`, `SetTransferDocument(id, …)` | Yolda kalan malın sonucu; gelen irsaliye no ve tarihi (ADR-0077) |
| Sorgu | `GetTransferInsights(id)` | Satırın rafı, eksiği, başka depodaki ve gelecek mal |
| Komut | `CreateAdjustment`, `UpdateAdjustment`, `SubmitAdjustment`, `ReturnAdjustment`, `ApproveAdjustment`, `CancelAdjustment` | Fire ve düzeltme fişi |
| Sorgu | `ListStockSummary(warehouseId?)`, `GetStockCard(variantId, warehouseId?, from, to)` | Ürün bazında stok; kart ve ekstre |
| Komut | `RecountLines(id, lineIds)`, `ZeroUncounted(id)`, `CreateShelfGrid(…)` | Yeniden sayım, sayılmayana sıfır, toplu raf açma |
| Komut | `ReserveStock(source, lines)`, `ReleaseReservation(source)` | sales, manufacturing |
| Komut | `ConsumeMaterials(workOrder, lines)`, `ReceiveProduction(workOrder, lines)` | manufacturing |
| Komut | `ShipToSubcontractor(source, reservedFor, partner, lines)`, `ReturnFromSubcontractor(source, lines)`, `RequestSubcontractService(source, serviceVariant, qty, qtyReceived)` | manufacturing; fason (ADR-0020). `ConsumeMaterials` fasoncu verilince onun lokasyonundan düşer |
| Komut | `AdjustReceiptCost(receiptLineId, newUnitCost, reason)` | purchase; fatura fiyat farkı |
| Komut | `MoveToQuarantine(lines, reason)`, `ReleaseFromQuarantine(lines)`, `ScrapStock(lines, reason)` | quality, maintenance |
| Sorgu | `GetAvailability(variantId, warehouseId?, date?)` | Eldeki, rezerve, kullanılabilir, gelecek |
| Sorgu | `GetLots(variantId, warehouseId)` | Lot/seri ve SKT |
| Sorgu | `GetTransfer(id)`, `ListTransfersBySource(source)` | Kaynak belgeden sevk durumunu görmek için |
| Sorgu | `GetSubcontractMaterials(source)`, `GetSubcontractServices(sourceIds, rates)` | Fasoncuya giden malzeme; hizmet siparişi ve fiyatı (purchase `stock.subcontract-service` ile verir) |
| Sorgu | `GetUnitCost(variantId, warehouseId?)` | Ortalama veya standart maliyet (`product.cost.read` gerekir) |
| Olay | `stock.delivery-done.v1` | transfer, kaynak, satır bazında sevk edilen miktar, lot/seri, araç ve sürücü bilgisi |
| Olay | `stock.receipt-done.v1` | transfer, kaynak, satır bazında kabul miktarı, lot |
| Olay | `stock.return-received.v1` | müşteri iadesi girişi |
| Olay | `stock.return-shipped.v1` | tedarikçiye iade çıkışı |
| Olay | `stock.transfer-cancelled.v1` | kaynak |
| Olay | `stock.subcontract-changed.v1` | fason hizmet ihtiyacının toplam durumu: fasoncu, hizmet, miktar, teslim alınan, iptal |
| Olay | `stock.valuation-posted.v1` | değerleme kayıtları (hesap rolü, tutar) |
| Olay | `stock.reorder-suggested.v1` | varyant, depo, miktar, rota |
| Olay | `stock.delivery-requested.v1` | sevk emri oluştu (quality çıkış kontrolü için) |
| Olay | `stock.low-stock.v1` | kritik seviye altına düştü |
| Genişleme noktası | `stock.can-ship` | Transfer tamamlanmadan önce sorulur; quality çıkış kontrolü "hayır" ve gerekçe dönebilir |
| Genişleme noktası | `stock.can-move-on-date` | Hareketten önce sorulur; accounting kilitli dönemde "hayır" döner |
| Genişleme noktası | `stock.transfer-panel`, `stock.count-panel` | Transfer ve sayım kaydında başka modüllerin paneli (edocument e-İrsaliye, quality muayene, accounting muhasebe kaydı) |
| Genişleme noktası | `stock.receipt-destination` | Mal kabulde hedef lokasyonu değiştirme (quality giriş kontrolü varsa karantina lokasyonu) |

## İzinler

`stock.transfer.read|create|update|confirm|validate|cancel`, `stock.move.read`, `stock.count.read|create|validate`, `stock.adjustment.read|create|approve`, `stock.reorder.manage`, `stock.valuation.read|close`, `stock.warehouse.manage`, `stock.settings.manage`. Kayıt kuralı: "yalnızca atanmış depolar".

## Ayarlar

Negatif stok, maliyet bazı (şirket / depo), varsayılan maliyet yöntemi, sevk ve kabul adım sayısı, otomatik rezervasyon (sipariş onayında / sevk emrinde), FEFO, sayımda freeze varsayılanı, barkod okutma zorunluluğu, depolar arası transferde teslim alma, düzeltme fişinde ikinci onay tutarı.

## Raporlar

Stok durumu (tarihe göre geriye dönük), stok hareket dökümü, stok yaşlandırma, SKT raporu, ABC analizi, depo bazında değer, envanter (yıl sonu envanter defteri için miktar ve değer), sayım farkları, devir hızı, ölü stok.

## Bildirimler

Kritik stok → satın alma sorumlusu; SKT yaklaşan lot → depo sorumlusu; geciken transfer → depo sorumlusu; sayım farkı eşik üstü → depo müdürü; yola çıkan mal → karşı deponun sorumlusu; onay bekleyen fiş → depo sorumlusu, sonucu → açan kişi.

## Türkiye'ye özgü

e-İrsaliye alanları (araç plakası, dorse plakası, sürücü adı ve TCKN, taşıyıcı VKN); irsaliye düzenleme ve fiili sevk zamanı; LIFO yokluğu; yıl sonu envanter ve envanter defteri için değerleme raporu; konsinye depo.

## Özel alanlar

Depo, lokasyon, transfer emri, fire ve düzeltme fişi, lot.

## Kabul kriterleri

1. Mal kabul (100 adet × 10,00) ve (100 adet × 12,00) sonrası ortalama 11,00; 50 adet çıkış 550,00 değerlenir. FIFO'da aynı çıkış 500,00 değerlenir.
2. Negatif stok kapalıyken eldekinden fazla çıkış reddedilir; açıkken izin verilir ve düzeltme kaydı sonradan oluşur.
3. Kısmi sevk: 10 adetlik sevk emrinde 6 adet doğrulanır, 4 adet için backorder oluşur; olay 6 adetle yayınlanır.
4. Seri takipli üründe aynı seri ikinci kez girilemez.
5. FEFO: farklı SKT'li iki lottan en yakın SKT'li rezerve edilir; süresi geçmiş lot rezerve edilmez.
6. Sayım farkı (+3, −2) için sayım farkı lokasyonuna hareketler ve değerleme kaydı oluşur.
7. Tekrar gelen aynı komut (aynı idempotency anahtarı) ikinci transfer oluşturmaz.
8. Kapalı döneme tarihli hareket reddedilir.

## Sürüm aşamaları

- **MVP:** Depo, lokasyon, tek adımlı kabul/sevk/transfer, hareket, quants, rezervasyon, lot/seri, ortalama maliyet, sayım, stok raporları, satış/satın alma komutları ve olayları.
- **v1.1:** İki/üç adımlı akış, FIFO, FEFO, yeniden sipariş kuralları, fatura fiyat farkı dağıtımı, dönem kilidi, mobil sayım.
- **Sonra:** Dalga toplama, konsinye, el terminali uygulaması, standart maliyet (manufacturing ile).

## Uygulama durumu

MVP ve v1.1 kapsamı tamamdır. Kitapçıktan ayrılan ya da sonraya kalan noktalar:

- **Adım sayısı depodadır** ve emir açılırken emre yazılır; ayar sonradan değişse de süren emrin akışı değişmez. İki adımda toplama ve sevk, üç adımda araya paketleme girer. Kabulde ikinci adım yerleştirme, üçüncü adım araya giren kontroldür (ADR-0043).
- **Barkod okutma zorunluyken** okutulmayan satır doğrulanmaz.
- **Dönem kilidi** (`stock_period_locks`) maliyet kapanışından ayrıdır: yalnızca bitmiş ay kilitlenir ve yalnızca son kilit açılabilir.
- **Mobil sayım** beklenen miktarı göstermez; raf ve ürün okutulur.
- **Yeniden sipariş kuralı** izinleri `stock.reorder-rule.*` kayıt izinleridir. Üretim rotalı öneri manufacturing modülünde iş emrine döner.
- **Toplu toplama** seçilen sevkleri tek listede raf sırasıyla verir; rotaya ya da saate göre dalga planı yoktur.
- **Sonraya kalanlar:** dalga planı, konsinye, el terminali uygulaması, fazla mal kabul toleransı, "yalnızca atanmış depolar" kayıt kuralı, sarf (iç tüketim) fişi.
