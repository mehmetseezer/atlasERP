# Petrol mavisi tasarım (yedek öneri)

Durum: **Beğenildi, rafa kaldırıldı.** Ana tasarım olarak kurumsal (D365 düzenli) tasarım seçildi.
İleride ikinci tema ya da sade arayüz olarak tekrar ele alınabilir.

## Kimlik

| Rol | Değer |
| --- | --- |
| Ana renk (brand-600) | `#0f6670` petrol mavisi |
| Vurgu (accent-500) | `#d48b22` kehribar |
| Zemin | `#f5f4f1` sıcak gri |
| Yazı | `#1d2226` / `#4f565c` / `#858b90` |
| Durum | başarı `#2c7a4b`, uyarı `#a86512`, hata `#b23a31` |
| Font | IBM Plex Sans, kodlar için IBM Plex Mono |
| Köşe | 6 / 8 / 12 px |

Tüm tokenlar `tokens.css` içinde `--atlas-*` değişkenleri olarak tanımlı; `.dark` sınıfı koyu temayı açar.

## Ekranlar

`screens/` klasöründe: sipariş listesi, sipariş kaydı, genel bakış, komut paleti, koyu tema (liste ve kayıt), mobil liste.

## Kaynağı açmak

`index.html?s=list|record|dash|palette|mobile` (koyu tema için `&dark=1`).
Fontlar ve ikonlar `node_modules` yolundan yüklenir; açmadan önce bu klasörde şunu çalıştırın:

```
npm i --no-save @fontsource/ibm-plex-sans @fontsource/ibm-plex-mono @tabler/icons-webfont
```
