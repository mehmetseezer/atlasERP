# assets · Sabit kıymetler

## Amaç ve kapsam

Maddi ve maddi olmayan duran varlıkların edinimden elden çıkarmaya kadar yaşam döngüsünü ve amortismanını yönetir. Kapsam:

- Sabit kıymet kartı: sınıf, edinim tarihi ve bedeli, faydalı ömür, amortisman yöntemi, yer, sorumlu, masraf merkezi, seri no, garanti bitişi.
- Edinim: alış faturasından (finance olayı) otomatik kart önerisi veya elle kart; birden çok kalemi tek kartta toplama, bir kalemi birden çok karta bölme.
- Amortisman: normal (eşit tutarlı) ve azalan bakiyeler yöntemi; kıst amortisman (binek otomobil, yıl içi edinim ayarı); aylık veya yıllık hesap; amortisman tablosu.
- Değer artışı (sonradan yapılan harcama, aktifleştirme), yeniden değerleme (VUK mükerrer 298, parametrik oran), değer düşüklüğü.
- Transfer (yer, sorumlu, masraf merkezi), satış, hurdaya ayırma, kayıp.
- Sayım: etiket (barkod/QR) ile sayım listesi ve fark raporu.
- Maddi olmayan duran varlıklar (yazılım, hak, geliştirme gideri) için itfa.

## Kapsam dışı

- Personel zimmeti (bilgisayar, telefon): `hr` zimmet kaydı; sabit kıymetle bağlantı opsiyoneldir (hr assets'i bilmez, assets ekranında hr paneli gösterilmez; zimmet hr'de `asset_ref` metin alanıyla tutulur).
- Bakım planı ve ekipman arızası: `maintenance` (ekipman kartı sabit kıymete referans verebilir).
- Kiralama (TFRS 16): sonraki sürüm.

## Bağımlılıklar

Zorunlu: `base`, `finance`. Opsiyonel yoktur. Komut verdiği: `finance` (`CreateInvoiceDraft`, sabit kıymet satış faturası). Dinlediği olay: `finance.invoice-posted.v1` (satırı `account_role = asset` olan alış faturaları), `finance.invoice-cancelled.v1` (iptal edilen faturanın bekleyen edinimleri kapanır).


## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`assets_assets`** | Kart | `code`, `name`, `class_id`, `status`, `acquisition_date`, `in_service_date`, `acquisition_cost` (Money), `salvage_value`, `useful_life_months`, `method` (`straight`, `declining`), `declining_rate`, `prorata` (`monthly`, `none`), `is_passenger_car`, `location_id`, `custodian_user_id`, `cost_center_id`, `serial_no`, `supplier_id`, `invoice_ref`, `warranty_until`, `barcode`, `parent_asset_id` |
| `assets_classes` | Sınıf | `code`, `name`, `default_life_months`, `default_method`, `account_role_set` (muhasebe hesap grubu: `building`, `machinery`, `vehicle`, `fixture`, `rights`…), `is_intangible` |
| `assets_depreciation_lines` | Amortisman tablosu | `asset_id`, `period`, `amount`, `accumulated`, `book_value`, `status` (`planned`, `posted`), `run_id` |
| `assets_depreciation_runs` | Amortisman çalıştırması | `period`, `status`, `posted_at`, `total` |
| `assets_events` | Değişiklik | `asset_id`, `type` (`improvement`, `revaluation`, `impairment`, `transfer`, `disposal`, `sale`), `date`, `amount`, `from`, `to`, `invoice_ref`, `note` |
| `assets_locations` | Yer | `code`, `name`, `parent_id`, `address` |
| `assets_counts` | Sayım | `date`, `location_id`, `status`, satırlar (`asset_id`, `found`, `note`) |
| `assets_pending_acquisitions` | Bekleyen edinim | `invoice_ref`, `invoice_line_ref`, `amount`, `description`, `status` (`pending`, `carded`, `ignored`) |

## Durum makinesi

`draft` → `in_service` (amortisman başlar) → `fully_depreciated` (amortisman biter, kart aktif kalır) → `disposed` (satış, hurda, kayıp). `in_service` iken askıya alma (`suspended`, amortisman durur) ve geri dönüş yetkiyle yapılabilir.

## İş kuralları

1. Kart `in_service` olmadan amortisman hesaplanmaz. Amortisman tablosu kart kaydedildiğinde planlanır ve parametre değişince ileriye dönük yeniden hesaplanır; `posted` satırlar değişmez.
2. Normal yöntem: yıllık amortisman = (bedel − hurda değeri) / faydalı ömür (yıl). Azalan bakiyeler: oran normal oranın iki katıdır ve yasal üst sınırı aşamaz (parametre); son yılda kalan değer tamamen amortismana ayrılır.
3. Kıst amortisman: binek otomobilde edinim yılında ay kıstelyevmi zorunludur; diğer kıymetlerde şirket ayarına bağlıdır. Kalan kıst tutarı son yıla eklenir.
4. Faydalı ömür VUK amortisman listesinden sınıfa göre önerilir (parametre tablosu); kullanıcı değiştirebilir ama listeden farklıysa uyarı verilir.
5. Değer artışı kartın kalan ömrüne yayılır; yeniden değerleme bedel ve birikmiş amortismanı aynı oranla artırır ve farkı ayrı izler.
6. Amortisman çalıştırması dönem bazında yapılır; aynı dönem iki kez kesinleştirilemez. Kesinleşince `assets.depreciation-posted.v1` yayımlanır (kart, sınıf, masraf merkezi, tutar).
7. Elden çıkarmada o ayın amortismanı (ayar: kıst) hesaplanır, kart `disposed` olur ve `assets.disposed.v1` (bedel, birikmiş amortisman, satış bedeli) yayımlanır. Satışta `finance.CreateInvoiceDraft` ile satış faturası taslağı açılır.
8. Alış faturasında `account_role = asset` satırı `assets_pending_acquisitions`'a düşer; kullanıcı karta dönüştürür, birleştirir veya yok sayar. Bekleyen edinim 30 günden eskiyse çalışma alanında uyarı verilir.
9. Kart silinemez; yalnızca `draft` kart silinebilir.

## Ekranlar ve menü

Modül seçicide **Sabit kıymetler** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Çalışma alanı (bekleyen edinimler, bu ayın amortismanı, garantisi biten, sayım farkları) | Çalışma alanı |
| Kıymetler | Sabit kıymetler, Bekleyen edinimler | Liste, Kayıt (sekmeler: Genel, Amortisman tablosu, Olaylar, Belgeler) |
| İşlemler | Amortisman çalıştırması, Transfer, Elden çıkarma, Yeniden değerleme | Kayıt, sihirbaz |
| Sayım | Sayımlar | Liste, Kayıt (mobil uyumlu tarama) |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Sınıflar, Yerler, Amortisman parametreleri | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Sorgu | `GetAsset(id)`, `FindAssets(filter)` | maintenance ve fleet ekipman/araç kartından referans |
| Olay | `assets.asset-in-service.v1` | |
| Genişleme noktası | `assets.can-post-on-date`, `assets.depreciation-run-panel`, `assets.disposal-panel` | accounting: dönem kilidi ve muhasebe kaydı paneli |
| Olay | `assets.depreciation-posted.v1` | dönem, satırlar |
| Olay | `assets.disposed.v1` | kart, tür, bedel, birikmiş, satış bedeli |
| Olay | `assets.revalued.v1`, `assets.transferred.v1` | |

## İzinler

`assets.asset.read|create|update|delete|export`, `assets.depreciation.run|post`, `assets.disposal.create`, `assets.revaluation.create`, `assets.count.manage`, `assets.report`, `assets.settings.manage`.

## Ayarlar

Kıst amortisman politikası, amortisman sıklığı (aylık/yıllık), azalan bakiyeler üst oranı, otomatik kart önerisi eşiği (tutar), etiket biçimi, yeniden değerleme oranı kaynağı.

## Raporlar

Sabit kıymet listesi (sınıf, yer, sorumlu), amortisman tablosu ve dönem amortismanı, birikmiş amortisman ve net defter değeri, edinim ve elden çıkarma raporu, yeniden değerleme raporu, sayım fark raporu.

## Bildirimler

Bekleyen edinim (haftalık özet) → sabit kıymet sorumlusu; garanti bitiyor (30 gün) → sorumlu; amortisman çalıştırması tamamlandı → muhasebe.

## Türkiye'ye özgü

VUK amortisman listesi (faydalı ömür ve oran), binek otomobilde kıst amortisman, azalan bakiyeler oranı sınırı, VUK mükerrer 298 yeniden değerleme, 2026 için doğrudan gider yazılabilecek tutar sınırı (parametre).

## Özel alanlar

Kart, sınıf.

## Kabul kriterleri

1. 120.000 TL, 5 yıl, normal yöntem kartın yıllık amortismanı 24.000 TL, aylık 2.000 TL'dir.
2. Azalan bakiyelerde son yıl net defter değeri sıfırlanır.
3. 15 Mart'ta edinilen binek otomobilde ilk yıl 10 aylık amortisman ayrılır, kalan kıst tutarı son yıla eklenir.
4. Aynı dönem amortismanı ikinci kez kesinleştirilemez.
5. Satılan kartta satış faturası taslağı açılır ve `assets.disposed.v1` yayımlanır.
6. `account_role = asset` satırlı alış faturası bekleyen edinim oluşturur.

## Sürüm aşamaları

- **MVP:** Kart, sınıf, normal ve azalan bakiyeler, amortisman çalıştırması, elden çıkarma, faturadan bekleyen edinim.
- **v1.1:** Kıst amortisman, değer artışı, yeniden değerleme, transfer, sayım ve etiket.
- **Sonra:** TFRS 16 kiralama, TFRS/VUK paralel defter, değer düşüklüğü testi.
