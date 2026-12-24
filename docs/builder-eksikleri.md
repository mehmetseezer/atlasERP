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
