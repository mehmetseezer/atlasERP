# Atlas Kurumsal v3 (önerilen, Fluent 2 hizalı)

Durum: **Öneri, onay bekliyor.** v2'nin düzeni korunur; renkler Atlas logosundan gelir ve kurallar Fluent 2 rehberine göre revize edildi.
`tokens.css` dosyasının sonundaki "v3" bölümü bu sürümün kaynağıdır.

## Renk

| Rol | Değer | Not |
| --- | --- | --- |
| Marka rampası | `#061724` … `#ebf3fc` (16 adım) | Logodaki `#0f548c`, `#0f6cbd`, `#479ef5` bu rampanın 60, 80 ve 100. adımları |
| Ana eylem | `#0f6cbd`, üzerine gelince `#115ea3`, basılınca `#0f548c` | Beyaz yazı 5,4:1 |
| Uygulama çubuğu ve ray | `#082338` (rampa 20) | Logo, beyaz 4 px köşeli zemin üstünde |
| Vurgu | Bakır `#b8642a` | Yalnızca metin dışı (işaret, çizgi) |
| Erişilebilir kontrol çizgisi | `#6b7380` | 4,8:1; giriş alanı alt çizgisi, onay kutusu |
| Koyu tema ana renk | `#479ef5`, üzerine koyu yazı `#0b1a2b` | 6,2:1 |

## Fluent 2 uyumu

| Konu | Fluent kuralı | Atlas v3 |
| --- | --- | --- |
| Yazı rampası | Caption 1 12/16, Body 1 14/20, Subtitle 2 16/22, Subtitle 1 20/26, Title 3 24/32 | Aynı ölçüler; font Source Sans 3 (Segoe yerine) |
| Büyük harf | Cümle düzeni, tamamı büyük harf kullanılmaz | Tüm grup başlıkları cümle düzenine çevrildi |
| Aralık | 4 px taban, 2/6/10 yalnızca ikon dolgusu | Uyumlu |
| Köşe | 0 gezinme çubukları, 2 rozet, 4 düğme/giriş, 8 büyük öğe, 12 açılır pencere | 0 uygulama çubuğu, 2 rozet, 4 kontroller, 8 kartlar, 12 komut paleti |
| Çizgi | 1 / 2 / 3 / 4 px | 1 kenar, 2 odak ve seçili alt çizgi, 3 seçili işaret |
| Yükselti | shadow2 … shadow64 | Kartlar shadow4 (kenarsız), menü shadow16, komut paleti shadow64, işlem çubuğu shadow2 |
| Hareket | Süre 50–500 ms, eğriler easyEase / decelerate / accelerate | Tokenlar tanımlı; `prefers-reduced-motion` ile hareket kapanır |
| Kontrast | Metin 4,5:1, büyük metin ve metin dışı 3:1 | Ölçüldü; kontrol kenarına erişilebilir alt çizgi eklendi |
| Odak | Klavye odağı görünür olmalı | 2 px dış + 1 px iç çift halka (listede "Kolonlar" örneği) |
| İkon | Normal ikon eylem için, dolu ikon seçili durum için | Gezinmede seçili öğe dolu ikon; ikon seti Tabler (Fluent ikonları yerine) |
| Düğme | Bir görünümde tek ana düğme; "Yeni + nesne" etiketi | "Yeni sipariş", her ekranda tek ana düğme |
| Menü | En fazla 300 px, grup başlığı, ayırıcı, tehlikeli işlem en sonda, yalnızca gerçek kısayollar | Bölünmüş "Sevk et" düğmesi menüsü bu kurallarla çizildi |
| Kırılma noktaları | 320 / 480 / 640 / 1024 / 1366 / 1920 | Bileşenler bu aralıklarla yazılacak; %400 yakınlaştırmada 320 px'e akış |

Değerler fluent2.microsoft.design sayfalarından ve `@fluentui/tokens` paketinden doğrulandı.

## Kaynağı açmak

`index.html?s=ws|list|record|palette|mobile` (koyu tema için `&dark=1`). Önce bu klasörde:

```
npm i --no-save @fontsource/source-sans-3 @fontsource/source-code-pro @tabler/icons-webfont
```
