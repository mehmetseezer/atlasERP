# ADR-0044: Gelen e-belge kutusu ve e-İrsaliye

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 18 (e-Belge) iş kuralları 11–13; ADR-0033, ADR-0041

## Bağlam

e-Belge yalnızca satış faturası gönderiyordu. Tedarikçinin faturası elle giriliyor, sevk için irsaliye düzenlenemiyordu. Kitapçık gelen
belgenin kabulünü ve kayda dönüşmesini tek bir durum olarak tarif ediyor; oysa kabul edilen belge ayrıca dönüştürülür.

## Karar

- **Yanıt ile işlem ayrı alanlardır.** Kabul ve ret `response`, iletilmesi `response_state`, kayda dönüşme `status` alanındadır.
- **Ağ çağrısı yalnızca arka plan işindedir.** Alma ve yanıt kuyruktan gider; kullanıcı komutu entegratörü beklemez.
- **Entegratör yalnızca XML verir.** Belge bizim okuyucumuzla açılır; DOCTYPE içeren belge reddedilir. Entegratör başına çeviri yazılmaz.
- **Belge kaydı doğrudan kesinleştirmez.** Faturadan taslak alış faturası, irsaliyeden mal kabul emri doğar; izin finansta ve stokta
  ayrıca aranır. Belge var olan kayda da bağlanabilir.
- **Bağ, kaydın kendisine bakar.** Taslak silinir ya da kabul iptal edilirse belge yeniden dönüştürülebilir; ayrı olay dinlenmez.
- **e-İrsaliye sevk tamamlandıktan sonra düzenlenir** ve eksik taşıma bilgisi sevki durdurmaz; belge hatalı kalır, bilgi sevkte tamamlanır.
- **Giden belgeyle aynı yaşam döngüsü kullanılır:** numara, kuyruk, yeniden deneme ve durum izleme e-Fatura ile ortaktır.
- **VKN ve XML tabloda şifrelidir;** olay ve denetim kaydına yazılmaz.

## Sonuçlar

- `EDocumentProvider` arayüzüne eklenen `listInbox` ve `respond` isteğe bağlıdır; var olan entegratör modülleri çalışmaya devam eder.
- Stok ve ürün modülü isteğe bağlıdır; stok yoksa gelen irsaliye yalnızca yanıtlanır.
- Belgedeki tutar ile taslağın tutarı yuvarlamadan ötürü ayrılabilir; fark dönüştürürken uyarı olarak gösterilir.

## Değerlendirilen alternatifler

- **Sevki eksik taşıma bilgisinde durdurmak:** mal çıkmışken stok kaydı geride kalırdı.
- **Gelen faturayı otomatik kesinleştirmek:** eşleşmeyen ürün ve vergi hatası doğrudan deftere geçerdi.
