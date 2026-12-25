# ADR-0028: Kalite kararı ve karantina hareketi

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 28 (Kalite), iş kuralları 2, 3, 5, 6 ve 7

## Bağlam

Kalite, malın yerini kendisi değiştiremez; stok hareketi stokun işidir. Stok, kalite kurulu değilken de çalışmalıdır. Kitapçık
stoktan `MoveToQuarantine`, `ReleaseFromQuarantine` ve `ScrapStock` komutlarını bekler; stokta bunlar yoktu.

## Karar

- Stok üç komut sunar: `MoveToQuarantine`, `ReleaseFromQuarantine`, `ScrapFromQuarantine`. İzin `stock.quarantine.post`. Hurda
  komutunun adı kitapçıktan farklıdır, çünkü yalnızca karantinadaki malı hurdaya ayırır ve maliyeti geri verir.
- Planı olan malın kabulü `stock.receipt-destination` cevabıyla doğrudan karantinaya girer. Kabul sırasında hedef yer elle seçilmişse
  seçim korunur; mal muayene ekranından sonradan karantinaya alınabilir.
- Karar, kararı verenin izniyle aynı işlemde stokta uygulanır. Kabul edilen miktar serbest kalır, reddedilen miktar karantinada
  açılan uygunsuzluğa geçer.
- "Ret" durumu kısmi reddi de kapsar; miktarlar `qty_accepted` ve `qty_rejected` alanlarındadır. Kritik özellikte uygunsuzluk
  varsa ve ayar açıksa yalnızca partinin tamamı reddedilebilir.
- Uygunsuzluk kararının etkisi: olduğu gibi kullan (not zorunlu) serbest bırakır; hurda stoktan düşer ve maliyetini uygunsuzluğa yazar;
  yeniden işleme kapanışta serbest bırakır; iade, satın alma ya da stok iade belgesiyle çıkar ve kalite buna komut vermez.
- Sevkiyatı bekleten muayene `stock.can-ship` üzerinden transferi durdurur. Kullanıcı bu muayeneyi iptal edemez; transfer iptal
  edilince kapanır.
- Operasyon muayenesi yalnızca kayıttır, malı bloke etmez.

## Sonuçlar

- Muayene yapan rolde `stock.quarantine.post` da olmalıdır; hazır iki kalite rolü içerir, depo sorumlusu içermez.
- İade kararlı uygunsuzluk kapatılırken malın gerçekten iade edildiği denetlenmez.

## Değerlendirilen alternatifler

- **Hareketi olayla, sistem adına yapmak:** ekran "kabul" derken mal henüz serbest kalmamış olur ve stok hatası kullanıcıya görünmezdi.
- **Karantinayı yer yerine stok durumu yapmak (D365):** stokun bütün miktar hesaplarını değiştirirdi.
