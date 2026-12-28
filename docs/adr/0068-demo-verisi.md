# ADR-0068: Demo verisi: ayrı veritabanı, gerçek komutlarla oynanan senaryolar

- **Durum:** Öneri
- **Tarih:** 2026-12-28
- **Kaynak:** Ürün sahibinin isteği (bütün modüllerde senaryoları baştan sona görmek); ADR-0005

## Bağlam

Modüller boş açılıyordu. Bir ekranın işe yarayıp yaramadığı, birbirine bağlı kayıtlar olmadan görülemiyor: teklif siparişe, sipariş sevke,
faturaya, tahsilata ve muhasebe fişine dönüşmeli. Elle veri girmek uzun sürüyor ve kullanıcının kendi kayıtlarına karışıyordu.

## Karar

- **Demo ayrı bir veritabanıdır:** `var/demo`. `npm run demo` onu doldurup uygulamayı açar, `npm run dev` kendi veritabanıyla çalışmaya devam eder.
  Adres `127.0.0.1:3334`'tür; `localhost:3333`'teki oturumla çerez paylaşmaz. E-posta dışarı gönderilmez, e-belge test entegratöründe kalır.
- **Kayıtlar gerçek komutlarla açılır.** Tabloya yazılmaz, iş kuralı ve izin atlanmaz; belge, onu gerçekte açacak rolün kullanıcısıyla geçer.
- **Senaryolar tek zaman çizelgesinde oynanır.** Her senaryo kendi günlerini bekler, çizelge bütün senaryoları tarih sırasıyla ilerletir. Belge
  numaraları, stok ve defterler bu yüzden sıralıdır. Tarihler bugüne göredir; demo son dört ayı anlatır.
- **Sözleşmeye tip düzeyinde bağlıdır.** Senaryolar modüllerin `contracts/` tiplerini kullanır: komut değişince derleme, kural değişince
  `demo.e2e.test.ts` düşer. Test ayrıca işlenemeyen olay ve fişe dönüşmeyen belge kalmadığını denetler.
- **Kimlikler uydurmadır:** kontrol hanesi doğru, sırayla üretilmiş VKN, TCKN ve IBAN; `.test` uzantılı e-posta adresleri.

## Sonuçlar

- Yeni modül ya da akış, `apps/server/demo/scenarios/` altına senaryosuyla eklenir.
- Demo eskir: tarihleri doldurulduğu günde kalır. İki haftadan eskiyse komut bunu söyler; `npm run demo:reset` yeniden doldurur.
- Hazır iş rolleri tek modüle göre yazılmıştır. Belge başka modüle iş verince o modülün izni de gerekir; demo bunu ayrı bir rolle verir.
- Hazır bordro paketinde yeni yılın bir değeri yoksa demo eskisini sürdürür ve parametrenin kaynağına bunu yazar.

## Değerlendirilen alternatifler

- **Aynı veritabanında ikinci şirket:** kesinleşmiş fatura ve fişler silinemediği için demo geri alınamaz, kullanıcının verisine karışırdı.
- **Hazır veritabanı dosyası dağıtmak:** hızlıdır, ama her şema değişikliğinde yeniden üretilmesi gerekir ve tarihleri eskir.
- **Tablolara doğrudan yazmak:** olaylar doğmaz, modüller arası zincir (fiş, e-belge, bildirim) oluşmaz.
