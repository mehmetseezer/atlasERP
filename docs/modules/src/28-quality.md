# quality · Kalite

## Amaç ve kapsam

Giriş, proses ve çıkış kalite kontrollerini, uygunsuzlukları ve düzeltici/önleyici faaliyetleri (DÖF) yönetir. Kapsam:

- Kontrol planı: hangi ürün (veya kategori), hangi noktada (mal kabul, operasyon, sevkiyat), hangi özellikler (ölçüm, evet/hayır, seçim), numune büyüklüğü (sabit, yüzde, AQL tablosu), kabul limitleri.
- Muayene: olaydan otomatik açılan muayene kaydı; ölçüm girişi, sonuç (kabul, ret, şartlı kabul), muayene belgesi.
- Karantina: reddedilen veya bekleyen miktarın stock'ta karantina lokasyonuna alınması ve serbest bırakılması.
- Uygunsuzluk (NCR): kaynak (tedarikçi, üretim, müşteri şikâyeti, iç denetim), miktar, maliyet, karar (iade, yeniden işleme, hurda, sapma onayı).
- DÖF (CAPA): kök neden analizi (5 Neden, balık kılçığı alanları), aksiyonlar, sorumlu ve termin, etkinlik doğrulaması.
- Tedarikçi kalite puanı (red oranı) ve purchase değerlendirmesine veri.
- Kalibrasyon: ölçüm aletleri ve kalibrasyon tarihleri (v1.1).

## Kapsam dışı

- Doküman yönetimi (prosedür, talimat sürüm kontrolü): sonraki sürüm.
- İç denetim planlama: sonraki sürüm.
- İstatistiksel proses kontrol grafikleri (SPC): v1.1 rapor, gelişmiş SPC sonraki sürüm.

## Bağımlılıklar

Zorunlu: `base`, `product`. Opsiyonel: `stock`, `purchase`, `manufacturing`. Komut verdiği: `stock` (`MoveToQuarantine`, `ReleaseFromQuarantine`, `ScrapStock`). Dinlediği olaylar: `stock.receipt-done.v1` (giriş kontrolü), `manufacturing.operation-done.v1` (proses kontrolü), `stock.delivery-requested.v1` (çıkış kontrolü). purchase kurulu olduğunda tedarikçi bilgisini `stock.receipt-done` olayındaki kaynak referansından okur; purchase'a sorgu yapmaz.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`quality_control_plans`** | Kontrol planı | `name`, `trigger` (`receipt`, `operation`, `delivery`, `manual`), `product_id`, `category_id`, `supplier_id`, `operation_ref`, `sampling` (`all`, `fixed`, `percent`, `aql`), `sample_value`, `aql_level`, `is_active` |
| `quality_characteristics` | Özellik | `plan_id`, `name`, `type` (`measure`, `pass_fail`, `select`), `unit`, `nominal`, `lower_limit`, `upper_limit`, `options`, `is_critical` |
| **`quality_inspections`** | Muayene | `number`, `plan_id`, `source` (transfer, iş emri, operasyon), `variant_id`, `lot_no`, `qty_received`, `qty_sampled`, `qty_accepted`, `qty_rejected`, `inspector_user_id`, `status`, `result`, `decided_at`, `supplier_id` |
| `quality_inspection_results` | Ölçüm | `inspection_id`, `characteristic_id`, `sample_no`, `value`, `passed`, `note` |
| **`quality_ncrs`** | Uygunsuzluk | `number`, `source_type`, `source_ref`, `variant_id`, `lot_no`, `qty`, `supplier_id`, `partner_id` (müşteri), `description`, `severity`, `disposition` (`return`, `rework`, `scrap`, `use_as_is`), `cost`, `status`, `capa_id` |
| **`quality_capas`** | DÖF | `number`, `type` (`corrective`, `preventive`), `problem`, `root_cause`, `analysis_method`, `owner_user_id`, `due_date`, `status`, `effectiveness_check_date`, `effective` |
| `quality_capa_actions` | Aksiyon | `capa_id`, `description`, `owner_user_id`, `due_date`, `done_at`, `evidence_file_id` |
| `quality_instruments` | Ölçüm aleti (v1.1) | `code`, `name`, `calibration_interval_days`, `last_calibrated_at`, `next_due_at`, `certificate_file_id`, `status` |

## Durum makinesi

Muayene: `pending` → `in_progress` → `passed` · `failed` · `conditional` (sapma onayıyla kabul). Uygunsuzluk: `open` → `under_review` → `dispositioned` → `closed`. DÖF: `open` → `analysis` → `action` → `verification` → `closed` · (etkisiz) `action`'a geri.

## İş kuralları

1. Kontrol planı eşleştirme önceliği: ürün + tedarikçi > ürün > kategori + tedarikçi > kategori. Eşleşen plan yoksa muayene açılmaz.
2. Giriş kontrolü gerektiren mal kabulde (`stock.receipt-done`) miktar kabul ile birlikte karantinaya alınır (stock genişleme noktası `stock.receipt-destination` ile miktar doğrudan karantina lokasyonuna kabul edilir) ve muayene açılır.
3. Muayene sonucu: kabul edilen miktar `ReleaseFromQuarantine`, reddedilen miktar karantinada kalır ve uygunsuzluk açılır. Kritik özellikte tek ret tüm partiyi reddeder (ayar).
4. AQL örneklemesinde numune büyüklüğü ve kabul/ret sayıları parametre tablosundan (parti büyüklüğü ve seviye) okunur.
5. Proses kontrolü `manufacturing.operation-done.v1` ile açılır; operasyon sonrası mamul ayrı lokasyonda değilse muayene yalnızca kayıttır (bloke etmez), ret uygunsuzluk açar.
6. Çıkış kontrolü `stock.delivery-requested.v1` ile açılır; plan "sevkiyatı beklet" diyorsa stock'taki transfer quality genişleme noktası `stock.can-ship` ile muayene geçilene kadar `done` yapılamaz.
7. Uygunsuzluk kararı "iade" ise purchase iadesi önerilir (kullanıcı purchase'ta açar; quality purchase'a komut vermez), "hurda" ise `ScrapStock`, "yeniden işleme" ise manufacturing'de iş emri önerisi bilgi olarak gösterilir.
8. Tedarikçi red oranı (dönem, adet bazında) `quality.supplier-score-updated.v1` olarak yayımlanır; purchase bu olayı dinleyebilir (opsiyonel kullanım; purchase quality'ye bağımlı değilse dinlemez ve puan quality raporunda kalır).
9. Kalibrasyon tarihi geçmiş alet muayenede seçilemez (v1.1).

## Ekranlar ve menü

Modül seçicide **Kalite** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Kalite çalışma alanı (bekleyen muayeneler, karantinadaki miktarlar, açık uygunsuzluklar, terminli DÖF aksiyonları, tedarikçi red oranları) | Çalışma alanı |
| Muayene | Bekleyen muayeneler, Tüm muayeneler | Liste, Kayıt (ölçüm giriş tablosu, limit dışı değer kırmızı) |
| Uygunsuzluk | Uygunsuzluklar | Liste, Kayıt |
| DÖF | DÖF kayıtları, Aksiyonlarım | Liste, Kanban, Kayıt |
| Ana veriler | Kontrol planları, Ölçüm aletleri | Liste, Kayıt |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | AQL tabloları, Uygunsuzluk türleri, Kalite parametreleri | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `CreateNcr(source, data)` | helpdesk (müşteri şikâyetinden) ve dış kullanım |
| Sorgu | `GetInspectionStatusBySource(source)` | stock transfer paneli |
| Olay | `quality.inspection-passed.v1`, `quality.inspection-failed.v1` | |
| Olay | `quality.ncr-opened.v1`, `quality.capa-closed.v1` | |
| Olay | `quality.supplier-score-updated.v1` | |
| Genişleme noktası | `stock.can-ship`, `stock.transfer-panel`, `stock.receipt-destination` (sağlar) | |

## İzinler

`quality.plan.read|manage`, `quality.inspection.read|perform|decide`, `quality.ncr.read|create|disposition|close`, `quality.capa.read|manage|verify`, `quality.instrument.manage`, `quality.report`, `quality.settings.manage`.

## Ayarlar

Kritik özellikte tüm parti reddi, varsayılan örnekleme, karantina lokasyonu, çıkış kontrolünde sevkiyat bekletme, DÖF etkinlik kontrol süresi, numara serileri.

## Raporlar

Muayene sonuçları (ürün, tedarikçi, dönem), red oranı ve PPM, uygunsuzluk maliyeti, Pareto (uygunsuzluk türü), DÖF açık/kapalı ve termin uyumu, tedarikçi kalite puanı, ölçüm dağılımı ve Cpk (v1.1).

## Bildirimler

Muayene bekliyor → kalite kontrolcü; muayene reddedildi → satın alma veya üretim şefi; DÖF aksiyon termini yaklaşıyor → sorumlu; kalibrasyon tarihi yaklaşıyor → kalite.

## Türkiye'ye özgü

ISO 9001 ve IATF 16949 denetimlerinde istenen kayıt yapısı (muayene, uygunsuzluk, DÖF); TSE belge numarası alanı ürün kontrol planında.

## Özel alanlar

Kontrol planı, muayene, uygunsuzluk, DÖF.

## Kabul kriterleri

1. Giriş kontrol planı olan ürünün mal kabulünde miktar karantinaya alınır ve muayene açılır.
2. 100 adetlik partide 95 kabul, 5 ret: 95 adet serbest bırakılır, 5 adet için uygunsuzluk açılır.
3. Kritik özellikte tek ret ayarı açıkken tüm parti reddedilir.
4. Sevkiyat bekletme planı olan üründe muayene geçilmeden transfer tamamlanamaz.
5. DÖF etkinlik doğrulaması "etkisiz" ise kayıt aksiyon aşamasına döner.

## Sürüm aşamaları

- **MVP:** Kontrol planı, giriş muayenesi, karantina, uygunsuzluk, DÖF.
- **v1.1:** Proses ve çıkış kontrolü, AQL, tedarikçi puanı, kalibrasyon, Cpk.
- **Sonra:** Doküman yönetimi, iç denetim, SPC grafikleri.
