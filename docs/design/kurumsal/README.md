# Atlas Kurumsal tasarım (taslak)

Durum: **Öneri, onay bekliyor.** Düzen büyük kurumsal ERP'lerin alışılmış iskeletini izler
(üst uygulama çubuğu, sol gezinme, sekmeli işlem çubuğu, filtre paneli, açılır form bölümleri, sağda bilgi paneli).
Renk, font, ikon ve bileşen görünümü Atlas'a özgüdür.

## Kimlik

| Rol | Değer |
| --- | --- |
| Uygulama çubuğu | `#102439` koyu lacivert, altında bakır çizgi |
| Ana renk (brand-600) | `#1f4f8a` lacivert |
| Vurgu | `#b8642a` bakır (aktif gezinme işareti, uyarı kutucuğu, mobil ekle düğmesi) |
| Zemin / yüzey | `#f2f3f5` / `#ffffff` |
| Yazı | `#1b1f24` / `#48505c` / `#79818d` |
| Durum | başarı `#237a45`, uyarı `#9a5a00`, hata `#b3261e`, bilgi `#1f4f8a` |
| Font | Source Sans 3, kodlar için Source Code Pro |
| Köşe | 2 / 4 / 6 px |
| Satır yüksekliği | 32 px (yoğun) |

Tokenlar `tokens.css` içinde `--ax-*` değişkenleri; `.dark` sınıfı koyu temayı açar.

## Ekranlar

`screens/`: çalışma alanı, sipariş listesi, sipariş kaydı, koyu tema (kayıt ve liste), mobil liste.

## Kaynağı açmak

`index.html?s=ws|list|record|mobile` (koyu tema için `&dark=1`). Önce bu klasörde:

```
npm i --no-save @fontsource/source-sans-3 @fontsource/source-code-pro @tabler/icons-webfont
```
