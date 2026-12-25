# Module builder: CRM ile sınama

`addons/crm`, Modül Kitapçığı Bölüm 19'dan module builder ile üretildi. Tanımlar `addons/crm/builder/` altındadır ve
`/_dev/builder` ekranından değiştirilebilir. Kitapçığın altı kabul kriteri `apps/server/tests/crm.e2e.test.ts` içinde
"kabul 1" ile "kabul 6" adlarıyla sınanır.

## Sınama sırasında builder'a eklenenler

| İhtiyaç | Çözüm |
| --- | --- |
| Kayıp ya da eleme nedeni olmadan kapatılamaz | Düğmede `requireFields` |
| Aday görüşme sırasında da düzenlenir | Durumda `editable` |
| Var olan cariye bağlanan aday yeni cari açmaz | Düğmede `call.once` |
| Huni ekranı (kabul 4) | `board` |
| Aşamaya özgü zorunlu alanlar (kabul 4) | `requiredBy` |
| Aşama seçilince olasılığın gelmesi | Alanda `copyFrom` |
| Ağırlıklı gelir (kabul 5) | `measures` ve raporda `states` |
| Kendi kayıtları (kabul 6) | `ownership` ve `read-all` izni |
| Bir fırsattan ikinci teklif (kabul 3) | Aynı durumda kalan düğme |
| CRM'in olayları | `publishes` |
| Atama bildirimi, aktivite ve kapanış hatırlatması | `notifies`, `reminders` |
| Aktivite takvimi, etkinlik akışı, özel alanlar | `calendar`, `timeline`, `customFields` |
| Sahip alanında oturumdaki kullanıcı | Varsayılan `me` |

Biçimleri README "Görünüm ve otomasyon" başlığındadır.

## CRM'de elle yazılanlar

İş kuralıdır; builder üretmez.

- Mükerrer aday ve cari taraması ile uyarısı (kabul 1): `domain/duplicates.ts`, `application/lead-duplicates.ts`.
- Bütün teklifler kaybedilince fırsatın kaybedilmesi ve satışın kayıp nedeninin CRM'e çevrilmesi (kabul 3), ilk onaylı
  siparişte potansiyel carinin müşteri olması (kabul 2): `infrastructure/adapters/sales-events.ts`.

## Diğer modüllerde yapılan değişiklik

- `sales`: potansiyel cariye de teklif açılır; teklif kaynağını (`source`) saklar ve olaylarında `opportunityRef` olarak verir.
- `base`: vergi dairesine bağlanabilmek için `GetTaxOffice` sorgusu.

## Henüz olmayanlar

- Satış ekipleri, "ekibinin kayıtları" ve hedefler. Kendi kayıtları kuralı bugün "kendi" ya da "hepsi" ayrımını yapar.
- Puanlama ve sıcak aday eşiği, satış tahmini, dönüşüm oranı ve kampanya getirisi hesapları.
- Sıradaki aktivitesi olmayan fırsat uyarısı ve teklif gönderilince geçilecek aşama ayarı.
- Web formu, e-postadan aday alma ve içe aktarma, e-posta eşitleme, İYS.
- Saatli hatırlatma: tarih alanları saatsizdir.

# Sabit kıymetler (assets)

`addons/assets`, Modül Kitapçığı Bölüm 21'in MVP kapsamıyla builder'dan üretildi. Tanımlar `addons/assets/builder/`
altındadır. Kabul kriterleri `apps/server/tests/assets.e2e.test.ts` içinde sınanır.

## Builder'da eksik çıkanlar

Aşağıdakiler üretilen dosyada elle tamamlandı; builder'a eklenmedi.

| İhtiyaç | Bugünkü durum |
| --- | --- |
| Sınıf seçilince yöntemin gelmesi | `copyFrom` seçim alanında çalışmaz |
| Sistemin hesapladığı alan (toplam, kâr/zarar) | Her alan formda giriş olarak çıkar; "salt okunur" işareti yok |
| Düğmesi olmayan durum (tamamı ayrıldı, elden çıkarıldı) | Durum yalnız düğmeyle değişir; kodun koyduğu durum tanımlanamaz |
| Alış faturasının her satırına bir kayıt | `listens` olay başına tek kayıt açar |
| Yalnız satışta fatura taslağı açılması | Düğmedeki `call` koşula bağlanamaz |
| Yalnız olaydan doğan kayıt (bekleyen edinim) | Elle oluşturma ve silme kapatılamaz |
| "Garantisi 30 gün içinde bitenler" | Sayfa koşulunda ileri tarih yok; "bu ay" kullanıldı |
| İşlemler, Kurulum gibi menü grupları | Bütün kayıtlar "Kayıtlar" grubuna girer |
| Olayda satır listesi | Olay alanları tekil değerdir |

## Elle yazılan iş kuralları

- Amortisman planı, azalan bakiyeler ve dönem hesabı: `domain/depreciation.ts`.
- Planlama, dönem kesinleştirme ve satırların kilidi: `application/schedule.ts`.
- Finansla bağlantı: `infrastructure/adapters/finance-events.ts` (bekleyen edinim), `disposal-invoice.ts` (satış faturası taslağı).
- Bekleyen edinimin karta bağlanması: `infrastructure/adapters/acquisition-cards.ts`.

## Henüz olmayanlar

- Kıst amortisman (kabul 3, v1.1). Ocak dışında alınan binek otomobil taslakta kalır, kullanıma alınamaz.
- Muhasebe fişi: `accounting` modülü `assets` olaylarını v1.1'de tüketecek; bugün olay yayımlanır, fiş oluşmaz.
- Önceki yıllardan devreden kıymette açılış birikmiş amortismanı: ilk çalıştırma geçmiş ayların tamamını ayırır.
- İptal edilen alış faturasının bekleyen edinimi kendiliğinden kapanmaz; "yok say" ile kapatılır.

## Mevzuat dayanağı

Aralık 2026'da resmi kaynaklarla karşılaştırıldı:

- [VUK](https://www.mevzuat.gov.tr/MevzuatMetin/1.4.213.pdf) mükerrer 315: azalan bakiyelerde oran normalin iki katı, en
  çok %50; son yıla kalan değer tamamen ayrılır. Yöntem bilanço esasına göre defter tutanlara açıktır; modül bunu denetlemez.
- VUK 313: doğrudan gider yazma sınırı 2026 için 12.000 TL (588 sıra no.lu tebliğ).
- VUK 320: binek otomobilde kıst amortisman; ay kesri tam sayılır, kalan tutar son yıla eklenir. Kiralama ya da işletme
  amacıyla kullanılan otomobiller kapsam dışıdır.
- Hazır sınıfların ömürleri GİB'in Aralık 2024 tarihli
  [oran tablosuyla](https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2FAmortismanOranlariTablosu.pdf)
  aynıdır. Sonraki değişiklik ayrıca aranmadı. Makinede ömür sektöre göre değişir (hazır değer 10 yıl), binada yapı türüne
  göre (hazır değer beton, kargir ya da çelik).
