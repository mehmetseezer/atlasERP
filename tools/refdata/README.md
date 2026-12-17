# Genel ana veri kaynakları

`addons/base/infrastructure/migrations/0003_seed_master_data.sql` bu klasördeki
`generate-base-seed.mjs` ile üretilir. Uygulanmış migration değiştirilemez; veri
güncellemesi (yeni ilçe, ad değişikliği) yeni bir migration dosyasıyla yapılır.

| Veri | Kaynak | Sürüm | Lisans |
|---|---|---|---|
| Ülkeler (ISO 3166-1 alpha-2/alpha-3/sayısal kod, Türkçe ad) | npm `i18n-iso-countries` | 7.14.0 | MIT |
| 81 il (plaka kodu) ve 973 ilçe | npm `turkey-neighbourhoods` | 4.0.3 | MIT |
| Ölçü birimleri (UN/ECE Recommendation 20 kodları) | Seçki `generate-base-seed.mjs` içinde | — | — |
| Vergi daireleri | GİB resmî listesi (henüz yüklenmedi) | — | — |
| Bankalar (EFT kodu, SWIFT) | TCMB EFT katılımcı listesi (henüz yüklenmedi) | — | — |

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
