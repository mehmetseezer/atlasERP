# ADR-0033: Perakende satış, yazar kasa ve çevrim dışı satış

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 30 (Perakende satış)

## Bağlam

Kitapçık yazar kasa için `EcrProvider` arayüzünü ve "cihaz hatasında satış tamamlanmaz" kuralını verir. Şunları açık bırakır: cihazdan yanıt
alınamazsa ne olacağı, çevrim dışı satışın çakışmaları, vardiyanın finansa hangi belgelerle aktarılacağı ve e-Arşiv ile toplu faturanın ilişkisi.
Boş yerlerde D365 Commerce örnek alındı (vardiya sayımı, askıdaki satış, yönetici onayı, vardiya sonunda toplu fatura).

## Karar

- **Satış iki adımdır.** Önce taslak fiş yazılır, cihaz işlem (transaction) dışında çağrılır, sonra satış tamamlanır. Cihaz reddederse satış olmaz.
  Yanıt alınamazsa fiş "bekliyor" kalır, sepet kilitlenir ve yalnızca aynı içerikle yeniden denenir; fişin iki kez basılması böyle önlenir.
- **Cihaz bir sağlayıcıdır.** `pos.ecr-providers` noktasına ayrı modül olarak eklenir. Bu sürümde yalnızca `test` vardır; cihaz kimliği `HATA`
  reddi, `KOPUK` yanıtsızlığı dener. Sağlayıcısı olmayan kasada fiş numarası elle girilir ya da e-Arşiv düzenlenir.
- **Çevrim dışı satış tarayıcıda sıraya alınır**, her satışın `uuid`'si vardır ve sunucu aynı `uuid`'yi ikinci kez kaydetmez.
  Sunucunun yanıtı alınamayan sepet değiştirilemez; aynı `uuid` farklı tutarla gelirse reddedilir. Mal verilmiş olduğu
  için satış reddedilmez: fiyat, iskonto, sınır ve stok farkları fişte "kontrol edilecek" olarak görünür.
- **Vardiya kapanışında önce sayım, sonra aktarım.** Eşiği aşan kasa farkı yönetici PIN'i ister. Aktarım arka planda tek işlemde yapılır: stok,
  toplu satış faturası, ayrı iade faturası, net nakit ve kart tahsilatı, kasa hareketleri, fark. Hata vardiyada görünür ve yeniden denenir.
- **Toplu fatura e-belgeye çevrilmez** (`edocumentPolicy: 'skip'`): satışların mali belgesi yazar kasa fişi ya da perakende e-Arşiv'dir.
  Fatura, `postInvoice` ayarı açık değilse taslak bırakılır.
- **Yönetici onayı** PIN ile alınır, tek amaçlı ve tek kullanımlıktır; beş yanlış denemede kart kilitlenir.
- **Kasiyer yalnızca tanımlı olduğu mağazanın** kayıtlarını görür. Tanımsız kullanıcı kasayı kullanamaz.
- **Sepet hesabı tarayıcıda ve sunucuda aynıdır**; eşitlik testle korunur (`apps/server/tests/pos-cart.test.ts`).

## Sonuçlar

- Gerçek yazar kasa bağlı değildir. Üretimde kullanım için cihaza özel sağlayıcı modülü gerekir.
- Çevrim dışı satış için kasa sayfası açık kalmalıdır; sayfa bağlantı yokken yeniden yüklenemez.
- KDV dışında vergisi olan ya da birden çok vergili ürün kasada satılmaz.
- e-Arşiv ile satılan malın iadesinde gider pusulası programdan düzenlenmez.
- Hediye çeki satışı müşteri avansı olarak kaydedilir, ciroya girmez; ciro çek harcanınca oluşur.

## Değerlendirilen alternatifler

- **Cihazı işlem içinde çağırmak:** yavaş cihaz veritabanını kilitler, işlem geri alınırsa basılmış fiş kayıtsız kalırdı.
- **Fiş başına finans faturası:** günde yüzlerce fatura ve çift e-belge riski doğururdu.
- **Çakışan çevrim dışı satışı reddetmek:** tahsil edilmiş para ve verilmiş mal kayıt dışı kalırdı.
