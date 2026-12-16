# maintenance · Bakım

## Amaç ve kapsam

Ekipman ve makinelerin periyodik bakımını, arıza yönetimini ve bakım iş emirlerini yönetir. Kapsam:

- Ekipman kartı: kod, ad, tür, yer, üretici, model, seri no, devreye alma, garanti, sorumlu ekip, kritiklik, bağlı iş merkezi (manufacturing) ve sabit kıymet (assets) referansı, alt ekipmanlar.
- Bakım planı: takvim bazlı (her X gün/ay), sayaç bazlı (çalışma saati, km, adet), kontrol listesi, gerekli yedek parça ve süre.
- Arıza bildirimi: herkes bildirebilir (mobil uyumlu form, fotoğraf), arıza kodu ve öncelik.
- Bakım iş emri: önleyici, düzeltici, kestirimci; atanan teknisyen, planlanan tarih, kontrol listesi, kullanılan parça (stock çıkışı), işçilik süresi, maliyet, duruş süresi.
- Sayaç okumaları ve eşik uyarıları.
- Bakım takvimi ve teknisyen iş yükü.
- Göstergeler: MTBF (arızalar arası ortalama süre), MTTR (ortalama onarım süresi), plan uyumu.

## Kapsam dışı

- Üretim planlaması: `manufacturing`. Araç bakımı: `fleet`.
- Bina ve tesis yönetimi (enerji, kiralama): sonraki sürüm.

## Bağımlılıklar

Zorunlu: `base`. Opsiyonel: `stock`, `assets`, `manufacturing`. Komut verdiği: `stock` (`CreateDeliveryOrder` iç tüketim, `ScrapStock` hurda parça). Dinlediği olay: `manufacturing.workcenter-down.v1` (otomatik arıza iş emri). manufacturing'e `MarkWorkcenterDown/Up` komutu gönderebilir; bu komut manufacturing opsiyonel bağımlılığıyla uyumludur ve bağımlılık tablosundaki "komut verdiği" sütununda yer alır.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`maintenance_equipment`** | Ekipman | `code`, `name`, `type_id`, `location`, `manufacturer`, `model`, `serial_no`, `commissioned_at`, `warranty_until`, `team_id`, `criticality` (A/B/C), `workcenter_ref`, `asset_ref`, `parent_id`, `status` (`operational`, `down`, `in_maintenance`, `retired`) |
| `maintenance_plans` | Bakım planı | `equipment_id`, `name`, `trigger` (`calendar`, `meter`), `interval_days`, `meter_id`, `meter_interval`, `next_due_at`, `next_due_meter`, `checklist_id`, `estimated_minutes`, `parts` |
| `maintenance_meters` | Sayaç | `equipment_id`, `unit`, `current_value`, `last_read_at` |
| `maintenance_meter_readings` | Okuma | `meter_id`, `value`, `read_at`, `read_by` |
| **`maintenance_requests`** | Arıza bildirimi | `number`, `equipment_id`, `reported_by`, `reported_at`, `failure_code_id`, `description`, `photos`, `priority`, `status`, `work_order_id` |
| **`maintenance_work_orders`** | Bakım iş emri | `number`, `equipment_id`, `type` (`preventive`, `corrective`, `predictive`), `plan_id`, `request_id`, `team_id`, `technician_ids`, `planned_start`, `planned_end`, `actual_start`, `actual_end`, `downtime_minutes`, `status`, `labor_minutes`, `parts_cost`, `labor_cost`, `root_cause`, `resolution` |
| `maintenance_wo_parts` | Kullanılan parça | `work_order_id`, `variant_id`, `qty`, `delivery_ref` |
| `maintenance_checklists` | Kontrol listesi | `name`, `items` (soru, tür: evet/hayır, ölçüm, not) |
| `maintenance_wo_checks` | Kontrol sonucu | `work_order_id`, `item`, `result`, `value`, `note` |
| `maintenance_teams` | Ekip | `name`, `member_ids` |
| `maintenance_failure_codes` | Arıza kodu | `code`, `name`, `category` |

## Durum makinesi

Arıza bildirimi: `new` → `accepted` (iş emri açıldı) · `rejected`. Bakım iş emri: `draft` → `scheduled` → `in_progress` ↔ `waiting_parts` → `done` → `verified` (ayar) · `cancelled`. Ekipman durumu iş emriyle değişir: düzeltici iş emri başlayınca `down` veya `in_maintenance`, bitince `operational`.

## İş kuralları

1. Takvim planında bir sonraki tarih, son tamamlanan iş emrinin bitişinden (ayar: veya plan tarihinden) aralık kadar sonradır. Sayaç planında eşik değeri aşılınca iş emri açılır.
2. Plan tarihi yaklaşınca (ayar, varsayılan 7 gün) iş emri `scheduled` olarak otomatik oluşturulur; aynı plan için açık iş emri varsa yeni açılmaz.
3. Kullanılan parçalar `stock.CreateDeliveryOrder` (iç tüketim, masraf merkezi ekipmanınki) ile düşülür; stock kurulu değilse parça yalnızca maliyet olarak girilir.
4. Ekipmana bağlı iş merkezi varsa düzeltici iş emri başlayınca `manufacturing.MarkWorkcenterDown`, bitince `MarkWorkcenterUp` çağrılır (manufacturing kuruluysa).
5. `manufacturing.workcenter-down.v1` olayı, bağlı ekipman için (o ekipmanda açık düzeltici iş emri yoksa) arıza iş emri açar. Kendi komutuyla tetiklenen olay için ikinci iş emri açılmaz (olayın `origin` alanı maintenance ise atlanır).
6. Duruş süresi `down` durumunun başlangıç ve bitişinden hesaplanır.
7. Kontrol listesindeki zorunlu maddeler cevaplanmadan iş emri `done` olamaz; ölçüm limit dışıysa düzeltici iş emri önerilir.
8. Kritiklik A ekipmanın arıza bildirimi otomatik olarak `urgent` önceliğiyle açılır.

## Ekranlar ve menü

Modül seçicide **Bakım** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Bakım çalışma alanı (arızalı ekipman, bugünkü iş emirlerim, geciken planlı bakım, parça bekleyen iş emirleri, MTBF/MTTR) | Çalışma alanı |
| Talepler | Arıza bildir, Arıza bildirimleri | Mobil form, Liste |
| İş emirleri | Bakım iş emirleri, Bakım takvimi | Liste, Kanban, Takvim, Kayıt (mobil uyumlu kontrol listesi) |
| Ekipman | Ekipmanlar, Sayaç okumaları | Liste (ağaç), Kayıt |
| Planlar | Bakım planları | Liste, Kayıt |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Ekipman türleri, Arıza kodları, Kontrol listeleri, Ekipler | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `ReportFailure(equipmentRef, description, priority)` | helpdesk veya dış sistem |
| Sorgu | `GetEquipmentStatus(equipmentRef)` | manufacturing iş merkezi panelinde (genişleme noktası) |
| Olay | `maintenance.equipment-down.v1`, `maintenance.equipment-up.v1` | |
| Olay | `maintenance.workorder-done.v1` | ekipman, tür, duruş, maliyet |
| Genişleme noktası | `manufacturing.workcenter-panel` (sağlar) | |

## İzinler

`maintenance.equipment.read|manage`, `maintenance.request.create|read|accept`, `maintenance.work-order.read|create|execute|verify|cancel`, `maintenance.plan.manage`, `maintenance.report`, `maintenance.settings.manage`. `maintenance.request.create` tüm çalışanlara verilebilecek şekilde tasarlanmıştır. Kayıt kuralı: "ekibimin iş emirleri".

## Ayarlar

Otomatik iş emri öne alma süresi, takvim planı hesap tabanı, doğrulama adımı, varsayılan teknisyen saat maliyeti, iş emri numara serisi.

## Raporlar

Ekipman bazında arıza ve duruş, MTBF ve MTTR, plan uyum oranı, bakım maliyeti (parça, işçilik), teknisyen iş yükü, arıza kodu analizi.

## Bildirimler

Arıza bildirildi → bakım ekibi; iş emri atandı → teknisyen; planlı bakım gecikti → bakım şefi; kritik ekipman arızalı → bakım şefi ve üretim şefi.

## Türkiye'ye özgü

İş Sağlığı ve Güvenliği mevzuatına göre periyodik kontrol (basınçlı kap, kaldırma ekipmanı, elektrik tesisatı) için hazır kontrol listesi şablonları ve belge (rapor) ekleme; geçerlilik takibi.

## Özel alanlar

Ekipman, bakım iş emri.

## Kabul kriterleri

1. 30 günlük takvim planı, son bakım 1 Mart'ta bittiyse 24 Mart'ta (7 gün önce) iş emri açar, hedef tarih 31 Mart'tır.
2. Sayaç eşiği 500 saat, okuma 510 ise iş emri açılır; ikinci okumada yeni iş emri açılmaz.
3. İş merkezine bağlı ekipmanda düzeltici iş emri başlayınca manufacturing iş merkezi `down` olur ve döngüsel ikinci iş emri açılmaz.
4. Zorunlu kontrol maddesi boşken iş emri tamamlanamaz.
5. Kullanılan 2 rulman stoktan iç tüketim olarak düşer.

## Sürüm aşamaları

- **MVP:** Ekipman, arıza bildirimi, düzeltici ve takvim bazlı önleyici iş emri, parça kullanımı, kontrol listesi.
- **v1.1:** Sayaç bazlı plan, manufacturing entegrasyonu, MTBF/MTTR, bakım takvimi, mobil uyum iyileştirmeleri.
- **Sonra:** Kestirimci bakım (sensör verisi), tesis yönetimi.
