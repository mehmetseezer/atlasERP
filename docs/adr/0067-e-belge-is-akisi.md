# ADR-0067: e-Belge iş akışı: yapılacaklar listesi, ret kararı, tek adımda kabul ve kayıt

- **Durum:** Öneri
- **Tarih:** 2026-12-28
- **Kaynak:** Modül Kitapçığı 18 (e-Belge), iş kuralları 9 ve 11–13; ADR-0044

## Bağlam

Belgeler doğru üretiliyor ve gönderiliyordu, ama ekranlar kullanıcıya ne yapacağını söylemiyordu. Çalışma alanı sayılardan ve menüyü yineleyen
bağlantılardan oluşuyordu. Hatalı belge eksiğin nerede düzeltileceğini göstermiyordu. Alıcının reddettiği fatura, yapılmamış bir portal iptali
bildirilmeden finansta iptal edilemiyordu. Eksiği olan taslaklar modülde hiç görünmüyordu.

## Karar

- **İş, durumdan türetilir.** `GetWorklist` belge ve gelen kutusu durumlarını iş türlerine çevirir; ayrı bir görev tablosu yoktur. Kullanıcı yalnızca
  izni olan işleri görür. Yanıt bekleyen gelen belge kayda alma işi olarak ikinci kez sayılmaz.
- **Ret, e-Faturayı iptal eder.** GİB'in iptal, ihtar ve itiraz kılavuzuna göre ticari faturada iptal ret yanıtıyla olur; portal temel fatura içindir.
  Bu yüzden reddedilen belge finanstaki iptali engellemez. Fatura kendiliğinden iptal olmaz, kararı kullanıcı verir: finansta iptal eder ya da belgeyi
  gerekçesiyle kapatır (`resolved_at`, `resolution_note`).
- **Eksikler her açılışta yeniden hesaplanır.** Saklanan hata metni eskiyebilir; `fixes` güncel cari, şirket ve kaynak kaydından gelir.
- **Kabul ve kayıt tek işlemdir.** `ConvertInbox` `accept` alırsa yanıt aynı transaction'da işlenir; entegratöre iletim arka plandadır. Yanıt izni ayrıca aranır.
- **Mükerrer borç engellenir.** Aynı tedarikçinin aynı numaralı faturası, kesinleşmiş olsa da bağlanacak kayıt olarak önerilir.
- **E-posta çekirdeğin yazışmasıyla gider.** Yeni bir gönderim yolu açılmaz.

## Sonuçlar

- Çalışma alanı her açılışta birkaç sayım sorgusu ve en çok 50'şer satırlık listeler okur.
- E-postayla gönderilen PDF dosya deposunda ek olarak saklanır; bireysel alıcıda TCKN içerir ve satış belgelerindeki gibi şifrelenmez.
- Alıcı reddi iptal sayılacağı için reddin yanlışlıkla verildiği durumda yeni fatura kesilir; kapatma notu yalnızca iş listesini etkiler.
