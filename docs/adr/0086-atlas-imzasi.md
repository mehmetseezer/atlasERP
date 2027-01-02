# ADR-0086: Atlas imzası: kesik köşe, koyu Atlas mavisi, Archivo

- **Durum:** Kabul edildi
- **Tarih:** 2027-01-02

## Bağlam

Görünüm Fluent 2 değerlerini (renk, Segoe UI, gölge) izliyordu; ekran D365'ten ayırt edilemiyordu. Ürün satılacağı için
ilk bakışta tanınan, kendine ait bir görünüm istendi. Yerleşim, öğelerin yeri ve responsive davranış beğenildiği için aynı kalır.

## Karar

1. **Biçim:** Logodaki 45° kesik imzadır. Yalnızca anlam taşıyan yerde kullanılır: ana düğme, seçili menü, süreç adımı, durum
   etiketi, kayıt başlığı, dikkat isteyen sayı kartı, pencere, giriş ekranı. Yazı kutusu, tablo hücresi, ikincil düğme ve
   sıradan kart sade kalır.
2. **Renk:** Marka rampası koyu Atlas mavisine geçer (üst çubuk `#0e4299`, eylem `#1150b8`). Gök mavisi (`--ax-accent`) yalnızca
   kesik köşede ve sıradaki adımdadır, metin rengi olmaz. Zeminler değişmez. Gölge mavi tonludur.
3. **Vurgu en önemli bilgidedir:** üst çubuk ile karşılama alanı tek yüzeydir, kaydın ilk tutarı mavi bloktadır.
   Listede biten iş susar (küçük yeşil işaret), dikkat isteyen durum renkli kalır.
4. **Yazı tipi:** Archivo (değişken, OFL) paketten sunulur; her işletim sisteminde aynı görünür. Selawik kaldırıldı.
   Kod ve teknik kimlikler `--ax-code` ile eş aralıklı kalır.
5. **Yer:** Değerler `tokens.css`, biçim kuralları `signature.css` dosyasındadır ve en son yüklenir. Modüllerde stil yazılmaz.
6. **Grafik:** Seri sırası yeni mavi için yeniden hesaplandı; yan yana gelen renkler renk körlüğünde öncekinden daha ayrıktır.

## Sonuçlar

- Dolgulu düğme ve menüdeki kesik gradyanla çizilir, bütün tarayıcılarda aynıdır. Gölgeli ya da çerçeveli öğeler
  `corner-shape` kullanır; desteklemeyen tarayıcı (bugün Safari ve Firefox) onları yuvarlak köşeyle gösterir.
- Dokunmatik ekranda düğmenin dokunma alanı görünüşü değişmeden büyür.
- Belge çıktısında (teklif, sipariş, fatura) şirketin kendi rengi kullanılacaktır; ayrı iştir.
