# Genel ana veri kaynakları

`addons/base/infrastructure/migrations/0003_seed_master_data.sql` bu klasördeki
`generate-base-seed.mjs` ile üretilir. Uygulanmış migration değiştirilemez; veri
güncellemesi (yeni ilçe, ad değişikliği) yeni bir migration dosyasıyla yapılır.

| Veri | Kaynak | Sürüm | Lisans |
|---|---|---|---|
| Ülkeler (ISO 3166-1 alpha-2/alpha-3/sayısal kod, Türkçe ad) | npm `i18n-iso-countries` | 7.14.0 | MIT |
| 81 il (plaka kodu) ve 973 ilçe | npm `turkey-neighbourhoods` | 4.0.3 | MIT |
| Ölçü birimleri (UN/ECE Recommendation 20 kodları) | Seçki `generate-base-seed.mjs` içinde | — | — |
| Vergi daireleri (muhasebe birimi kodu) | [GİB Defterdarlık ve Vergi Daireleri Listesi](https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2FDefterdarl%C4%B1kveVergiDaireleriListesi.pdf), 860 kayıt | 2026-06-18 | Kamu verisi |
| Bankalar (EFT kodu) | [TCMB Ödeme Sistemleri Katılımcıları (2026)](https://www.tcmb.gov.tr/wps/wcm/connect/9fa62a85-5b6d-46c5-9b01-eb461d43723d/TCMB+%C3%96deme+Sistemleri+Kat%C4%B1l%C4%B1mc%C4%B1lar%C4%B1+(2025).pdf?MOD=AJPERES), 70 katılımcı | 2026 | Kamu verisi |

İl kodları ISO 3166-2 biçimindedir (`TR-34`) ve plaka koduyla aynı numarayı taşır.
İlçe kimlikleri (`TR-34-001`) il içinde Türkçe alfabetik sıradan üretilmiştir;
sonradan eklenen ilçeler yeni numara alır, var olan kimlikler değişmez.

## Yeniden üretme

Paketler ayrı bir klasöre açılır; kodları çalıştırılmaz, yalnızca JSON dosyaları okunur.

```sh
mkdir -p /tmp/refdata && cd /tmp/refdata
npm pack i18n-iso-countries@7.14.0 turkey-neighbourhoods@4.0.3
mkdir countries neighbourhoods
tar xzf i18n-iso-countries-7.14.0.tgz -C countries
tar xzf turkey-neighbourhoods-4.0.3.tgz -C neighbourhoods
cd -
node tools/refdata/generate-base-seed.mjs /tmp/refdata/countries/package /tmp/refdata/neighbourhoods/package \
  > addons/base/infrastructure/migrations/0004_....sql   # yeni dosya; 0003 değiştirilmez
```

## Lisans metinleri

### i18n-iso-countries

```
The MIT License (MIT)

Copyright (c) 2016 widdix GmbH

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

```

### turkey-neighbourhoods

```
MIT License

Copyright (c) 2020 Murat Gözel

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Bankaları yeniden üretmek

TCMB listesi PDF olarak yayımlanır. Yeni sürüm çıktığında:

```
pdftotext -layout <indirilen.pdf> tools/refdata/sources/tcmb-odeme-sistemleri-katilimcilari-<yıl>.txt
node tools/refdata/generate-bank-seed.mjs tools/refdata/sources/tcmb-odeme-sistemleri-katilimcilari-<yıl>.txt > <yeni migration>.sql
```

Uygulanmış migration değiştirilemez; yeni katılımcılar ve ünvan değişiklikleri yeni bir migration ile eklenir. SWIFT kodları bu listede yoktur, kullanıcı ekrandan girer.

## Vergi dairelerini yeniden üretmek

GİB listesi PDF olarak yayımlanır. Yalnızca muhasebe birimi kodu olan satırlar (vergi dairesi müdürlükleri ve Eskişehir Defterdarlığı) alınır; kodu olmayan şubeler bağlı oldukları vergi dairesinin kodunu kullanır. Betik, listenin başlığındaki toplamla (860) karşılaştırır ve uyuşmazsa durur.

```
pdftotext -layout <indirilen.pdf> tools/refdata/sources/gib-defterdarlik-ve-vergi-daireleri-<tarih>.txt
node tools/refdata/generate-tax-office-seed.mjs tools/refdata/sources/gib-defterdarlik-ve-vergi-daireleri-<tarih>.txt > <yeni migration>.sql
```
