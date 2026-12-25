# manufacturing · Üretim

## Amaç ve kapsam

Üretim ana verisini (ürün ağacı, rota, iş merkezi), planlamayı (MRP) ve atölyedeki uygulamayı (iş emri, operasyon, sarf, üretim bildirimi) yönetir. Kapsam:

- Ürün ağacı (BOM): çok seviyeli, varyanta özel satır, fire oranı, alternatif malzeme, yarı mamul ve fantom ağaç, sürüm ve geçerlilik tarihi.
- Rota: operasyon sırası, iş merkezi, hazırlık ve işlem süresi, paralel operasyon, fason operasyon.
- İş merkezi: kapasite (saat/gün), verimlilik, maliyet oranı (saat başı), çalışma takvimi, durum (çalışıyor, arızalı, bakımda).
- MRP: bağımsız talep (satış siparişleri, satış tahmini, kritik stok) → brüt ihtiyaç → eldeki ve gelecek stok → net ihtiyaç → planlı iş emri ve ikmal önerisi; teslim süresi ve parti büyüklüğü kuralları.
- İş emri: planlı, serbest, başladı, tamamlandı; malzeme rezervasyonu, operasyonlar, kısmi üretim bildirimi, yan ürün ve fire.
- Atölye ekranı: operatörün operasyonu başlatması, duraklatması, bitirmesi, miktar ve fire girmesi; barkodla iş emri ve malzeme okutma.
- Üretim maliyeti: malzeme + işçilik/makine (iş merkezi oranı × süre) + genel üretim gideri payı; standart ve gerçekleşen maliyet farkı.
- Fason üretim: malzemenin fasoncuya sevki, fason hizmet faturası (purchase üzerinden, stock rotası ile).

## Kapsam dışı

- Kalite kontrol planı ve muayene: `quality`.
- Makine bakımı: `maintenance`.
- Gelişmiş planlama ve çizelgeleme (sonlu kapasite optimizasyonu): sonraki sürüm.
- PLM ve mühendislik değişiklik yönetimi: sonraki sürüm; v1'de BOM sürümü.

## Bağımlılıklar

Zorunlu: `base`, `contacts` (fasoncu), `product`, `stock`. Opsiyonel: `sales`, `hr` (resmî tatiller). Komut verdiği: `stock` (`ReserveStock`, `ReleaseReservation`, `ConsumeMaterials`, `ReceiveProduction`, fason için `ShipToSubcontractor`, `ReturnFromSubcontractor`, `RequestSubcontractService`; ADR-0019). Dinlediği olaylar: `stock.receipt-done.v1` (gelen malzemenin rezervasyonu), `stock.delivery-done.v1` ve `stock.transfer-cancelled.v1` (fason sevk), `sales.order-confirmed.v1` (siparişe üretim).

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`manufacturing_boms`** | Ürün ağacı | `variant_id` veya `product_id`, `code`, `version`, `valid_from`, `valid_to`, `qty` (bu ağacın ürettiği miktar), `uom_id`, `type` (`normal`, `phantom`, `kit`, `subcontract`), `routing_id`, `is_default`, `status` |
| `manufacturing_bom_lines` | Ağaç satırı | `bom_id`, `variant_id`, `qty`, `uom_id`, `scrap_percent`, `operation_id` (hangi operasyonda tüketilir), `applies_to_variant_attrs`, `alternative_group` |
| `manufacturing_bom_byproducts` | Yan ürün | `bom_id`, `variant_id`, `qty` |
| **`manufacturing_routings`** | Rota | `code`, `name`, `version` |
| `manufacturing_operations` | Operasyon | `routing_id`, `sequence`, `name`, `workcenter_id`, `setup_minutes`, `run_minutes_per_unit`, `is_subcontract`, `quality_check_required` |
| **`manufacturing_workcenters`** | İş merkezi | `code`, `name`, `capacity_hours_per_day`, `efficiency`, `cost_per_hour`, `calendar_id`, `status`, `equipment_ref` |
| **`manufacturing_work_orders`** | İş emri | `number`, `variant_id`, `bom_id`, `routing_id`, `qty_planned`, `qty_produced`, `qty_scrapped`, `uom_id`, `warehouse_id`, `planned_start`, `planned_end`, `actual_start`, `actual_end`, `source` (MRP, sipariş, elle), `status`, `lot_no`, `standard_cost`, `actual_cost` |
| `manufacturing_wo_materials` | Malzeme ihtiyacı | `work_order_id`, `variant_id`, `qty_required`, `qty_consumed`, `operation_id`, `reservation_ref` |
| `manufacturing_wo_operations` | Operasyon uygulaması | `work_order_id`, `operation_id`, `status`, `qty_done`, `qty_scrap`, `started_at`, `finished_at`, `duration_minutes`, `operator_user_id` |
| `manufacturing_mrp_runs` | MRP çalıştırması | `run_at`, `horizon_days`, `status`, `params` |
| `manufacturing_mrp_suggestions` | MRP önerisi | `run_id`, `variant_id`, `qty`, `due_date`, `kind` (`produce`, `buy`), `demand_refs`, `status` (`new`, `accepted`, `ignored`) |
| `manufacturing_forecasts` | Satış tahmini | `variant_id`, `period`, `qty` |

## Durum makinesi

İş emri: `planned` → `released` (malzeme rezervasyonu) → `in_progress` (ilk operasyon başladı) → `done` (son bildirim) · `cancelled` (yalnızca tüketim yoksa; rezervasyon serbest kalır). `on_hold` ↔ `in_progress`. Operasyon: `pending` → `ready` → `in_progress` ↔ `paused` → `done`.

## İş kuralları

1. BOM döngüsü (ürün kendi alt seviyesinde) kaydedilemez. Fantom ağaç iş emrinde açılır, ayrı iş emri oluşturmaz.
2. Malzeme ihtiyacı = BOM satır miktarı × (iş emri miktarı / BOM miktarı) × (1 + fire oranı), birim çevrimi product sorgusuyla.
3. İş emri serbest bırakılınca malzemeler `stock.ReserveStock` ile rezerve edilir; yetersizse iş emri yine serbest kalır, eksik malzemeler işaretlenir ve stock eksikliği ikmal önerisi olarak yayımlar.
4. Sarf iki yöntemle: operasyon bitişinde otomatik (backflush, BOM'a göre) veya elle (gerçek miktar). Fark (fazla sarf) gerekçe ister.
5. Üretim bildirimi kısmi yapılabilir; `stock.ReceiveProduction` mamulü stoğa alır, lot iş emrinden gelir. Toplam bildirim planlanan miktarı tolerans dışında aşamaz.
6. Operasyon sırası zorunluysa (ayar) önceki operasyon bitmeden sonraki başlatılamaz. Kalite kontrolü gereken operasyon bitince `manufacturing.operation-done.v1` yayımlanır; quality muayeneyi açar.
7. İş merkezi `down` olunca (`MarkWorkcenterDown`) `manufacturing.workcenter-down.v1` yayımlanır; o iş merkezindeki planlı operasyonlar uyarı alır.
8. MRP: ufuk içindeki talepler; düşük seviye kodu sırasıyla patlatılır; eldeki + açık kabuller + planlı üretim − rezervasyon − emniyet stoğu; parti kuralı (lot-for-lot, sabit, minimum). Satın alınacak kalemler için öneri doğrudan purchase'a gitmez; stock ikmal önerisi olarak yayımlanır (Bölüm 20).
9. Maliyet: iş emri kapanınca gerçekleşen maliyet hesaplanır; standart maliyetle farkı `stock.valuation-posted` ile muhasebeye gider (stock değerlemeyi yapar, manufacturing maliyet bileşenlerini `ReceiveProduction` komutunda iletir).
10. Siparişe üretim: rotası "üret" olan satış siparişi satırı için iş emri önerisi oluşur; onaylı iş emri siparişe bağlanır ve mamul doğrudan o siparişe rezerve edilir.

## Ekranlar ve menü

Modül seçicide **Üretim** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Üretim çalışma alanı (bugünkü iş emirleri, eksik malzemeli iş emirleri, geciken iş emirleri, iş merkezi doluluk, MRP önerileri) | Çalışma alanı |
| Planlama | MRP çalıştır, MRP önerileri, Satış tahmini, Planlama tahtası | Kayıt, Liste, takvim/Gantt |
| Uygulama | İş emirleri, Atölye ekranı, Fason işler | Liste, Kanban, Kayıt; atölye ekranı tam ekran, büyük düğmeler, dokunmatik |
| Ana veriler | Ürün ağaçları, Rotalar, İş merkezleri, Operatörler | Liste, Kayıt (ağaç görünümü) |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Üretim parametreleri, Parti kuralları | Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `MarkWorkcenterDown(id, reason)`, `MarkWorkcenterUp(id)` | maintenance de kullanabilir (manufacturing'e opsiyonel bağımlıdır) |
| Sorgu | `GetBom(variantId, date?)`, `ExplodeBom(variantId, qty)` | product maliyet simülasyonu, quality |
| Sorgu | `GetWorkcenter(id)`, `ListWorkcenters()` | maintenance ekipman eşleşmesi |
| Komut | `ScheduleOperation(...)` | planlama tahtası; operasyonu güne sabitler ya da iş merkezini değiştirir (ADR-0017) |
| Komut | `SendToSubcontractor`, `ReceiveFromSubcontractor`, `TakeBackFromSubcontractor` | fason operasyon (ADR-0019) |
| Olay | `manufacturing.work-order-released.v1`, `manufacturing.work-order-done.v1` | |
| Olay | `manufacturing.operation-done.v1` | iş emri, operasyon, miktar, kalite kontrol gerekli mi |
| Olay | `manufacturing.workcenter-down.v1`, `manufacturing.workcenter-up.v1` | |

## İzinler

`manufacturing.bom.read|manage`, `manufacturing.routing.manage`, `manufacturing.workcenter.manage`, `manufacturing.work-order.read|create|release|cancel|close`, `manufacturing.work-order.schedule`, `manufacturing.subcontract.manage`, `manufacturing.operator.read|manage`, `manufacturing.shopfloor.operate`, `manufacturing.mrp.run|accept`, `manufacturing.cost.read`, `manufacturing.report`, `manufacturing.settings.manage`.

## Ayarlar

Sarf yöntemi varsayılanı, operasyon sırası zorunluluğu, üretim fazlası toleransı, MRP ufku ve emniyet stoğu kullanımı, iş emri numara serisi, genel üretim gideri yükleme oranı, atölye ekranı oturum biçimi (kart okutma, PIN).

## Raporlar

İş emri durumu, planlanan ve gerçekleşen (miktar, süre, maliyet), iş merkezi doluluk ve verimlilik (OEE: kullanılabilirlik × performans × kalite), fire analizi, malzeme sarf farkı, MRP öneri raporu, maliyet farkları.

## Bildirimler

Eksik malzeme → üretim planlamacı; iş emri gecikti → planlamacı; iş merkezi arızalı → üretim şefi ve bakım; MRP tamamlandı → planlamacı.

## Türkiye'ye özgü

Fason üretimde sevk irsaliyesi ve fason hizmet faturası (KDV tevkifatı fason tekstil/konfeksiyon işlerinde, finance tevkifat kodu); 7/A maliyet hesapları (710, 720, 730) muhasebe eşlemesinde.

## Özel alanlar

Ürün ağacı, iş emri, iş merkezi.

## Kabul kriterleri

1. 100 adet mamul, satırda 2 adet ve %5 fire: malzeme ihtiyacı 210 adettir.
2. Döngüsel BOM kaydı reddedilir.
3. Serbest bırakılan iş emri malzemeyi rezerve eder; iptalde rezervasyon kalkar.
4. 60 + 40 kısmi bildirimle 100'lük iş emri `done` olur; stoğa 100 adet girer.
5. Kalite kontrol gerekli operasyon bitince `manufacturing.operation-done.v1` yayımlanır.
6. MRP, 3 seviyeli ağaçta yarı mamul için planlı iş emri, hammadde için ikmal önerisi üretir.
7. İş merkezi arızalı işaretlenince olay yayımlanır ve planlama tahtasında operasyonlar uyarı ikonu alır.

## Sürüm aşamaları

- **MVP:** BOM, rota, iş merkezi, iş emri, rezervasyon, sarf (backflush ve elle), üretim bildirimi, siparişe üretim, iş emri maliyeti.
- **v1.1:** MRP, atölye ekranı, satış tahmini, fason üretim, OEE raporu, planlama tahtası.
- **Sonra:** Sonlu kapasite çizelgeleme, PLM, makine veri toplama (IoT).
