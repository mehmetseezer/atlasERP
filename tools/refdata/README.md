# Genel ana veri kaynakları

`addons/base/infrastructure/migrations/0003_seed_master_data.sql` bu klasördeki
`generate-base-seed.mjs` ile üretilir. Uygulanmış migration değiştirilemez; veri
güncellemesi (yeni ilçe, ad değişikliği) yeni bir migration dosyasıyla yapılır.

| Veri                                                                                                  | Kaynak                                                                                                                                                                                                                         | Sürüm              | Lisans      |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | ----------- |
| Ülkeler (ISO 3166-1 alpha-2/alpha-3/sayısal kod, Türkçe ad)                                           | npm `i18n-iso-countries`                                                                                                                                                                                                       | 7.14.0             | MIT         |
| 81 il (plaka kodu) ve 973 ilçe                                                                        | npm `turkey-neighbourhoods`                                                                                                                                                                                                    | 4.0.3              | MIT         |
| Ölçü birimleri (UN/ECE Recommendation 20 kodları)                                                     | Seçki `generate-base-seed.mjs` içinde                                                                                                                                                                                          | —                  | —           |
| Vergi daireleri (muhasebe birimi kodu)                                                                | [GİB Defterdarlık ve Vergi Daireleri Listesi](https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2FDefterdarl%C4%B1kveVergiDaireleriListesi.pdf), 860 kayıt | 2026-06-18         | Kamu verisi |
| Bankalar (EFT kodu)                                                                                   | [TCMB Ödeme Sistemleri Katılımcıları (2026)](<https://www.tcmb.gov.tr/wps/wcm/connect/9fa62a85-5b6d-46c5-9b01-eb461d43723d/TCMB+%C3%96deme+Sistemleri+Kat%C4%B1l%C4%B1mc%C4%B1lar%C4%B1+(2025).pdf?MOD=AJPERES>), 70 katılımcı | 2026               | Kamu verisi |
| Para birimleri (ISO 4217 kodu, küçük birim basamağı)                                                  | npm `currency-codes`; Türkçe ad ve sembol Node ICU (CLDR) verisinden                                                                                                                                                           | 2.2.0              | MIT         |
| GİB vergi türü kodları (711 kod)                                                                      | [GİB Vergi Türü Kodları](https://cdn.gib.gov.tr/api/gibportal-file/file/getFileResources?objectKey=arsiv%2Fyardim-kaynaklar%2Fyararli-bilgiler%2Fvergi-turu-kodlari.pdf)                                                       | 2026               | Kamu verisi |
| KDV istisna, ÖTV istisna, özel matrah, ihraç kayıtlı satış (112 kod) ve KDV tevkifat (52 kod) kodları | [GİB UBL-TR Kod Listeleri](https://ebelge.gib.gov.tr/dosyalar/kilavuzlar/UBLTR_1.2.1_Kilavuzlar.zip)                                                                                                                           | 1.43 (Temmuz 2026) | Kamu verisi |
| Teslim koşulları (Incoterms 2020 kodları, Türkçe karşılık)                                            | Seçki `generate-finance-seed.mjs` içinde                                                                                                                                                                                       | 2020               | —           |

İl kodları ISO 3166-2 biçimindedir (`TR-34`) ve plaka koduyla aynı numarayı taşır.
İlçe kimlikleri (`TR-34-001`) il içinde Türkçe alfabetik sıradan üretilmiştir;
sonradan eklenen ilçeler yeni numara alır, var olan kimlikler değişmez.

Tek Düzen Hesap Planı (271 ana hesap, sınıf ve grup adları) şirket kurulumunda yüklendiği için migration değil,
`addons/accounting/domain/chart-data.ts` dosyasıdır. Kaynak: [1 Sıra No.lu Muhasebe Sistemi Uygulama Genel
Tebliği, V-B "Hesap Planı"](https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=MEVZUAT_TEBLIGLER%2FUNIVERSAL%2F2025%2Farsiv_yedek_fileadmin_mevzuatek_eski_muhsisteb1ekmuh5_04102019.pdf)
(GİB mevzuat arşivi). Bölümün metni `sources/gib-msugt-hesap-plani.txt` içindedir:

```
pdftotext -layout <tebliğ.pdf> /tmp/teblig.txt   # "B – HESAP PLANI" ile "C –" arası kaynak dosyasına
node tools/refdata/generate-chart-of-accounts.mjs tools/refdata/sources/gib-msugt-hesap-plani.txt > addons/accounting/domain/chart-data.ts
```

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

## Finansal ana veriyi yeniden üretmek

Para birimleri, vergi türü kodları ve teslim koşulları (`0007_seed_financial_data.sql`):

```
cd /tmp/refdata && npm pack currency-codes@2.2.0 && mkdir cc && tar xzf currency-codes-2.2.0.tgz -C cc && cd -
pdftotext -layout <vergi-turu-kodlari.pdf> tools/refdata/sources/gib-vergi-turu-kodlari.txt
node tools/refdata/generate-finance-seed.mjs /tmp/refdata/cc/package tools/refdata/sources/gib-vergi-turu-kodlari.txt > <yeni migration>.sql
```

İstisna ve tevkifat kodları (`0009_seed_tax_exemptions_and_withholding.sql`). GİB kılavuz paketindeki
"UBL-TR Kod Listeleri" PDF'inin metni çıkarılır, ilgili bölüm (Kısmi istisna listesinden Tevkifat
listesinin sonuna kadar) kaynak dosyasına konur. PDF'te uzun adlar birkaç satıra kırılır; betik bunu
çözer, her listenin beklenen kod sayısını ve oranları doğrular, uyuşmazlıkta durur. Yeni sürümde
sayılar değiştiyse betikteki `EXPECTED` tablosu kod listesine bakılarak güncellenir.

```
pdftotext -layout "UBL-TR Kod Listeleri - V <sürüm>.pdf" /tmp/kod.txt
# 1.8 bölümündeki "KISMİ İSTİSNA KODLARI LİSTESİ" ile "1.10" başlığı arası:
#   tools/refdata/sources/ubltr-kod-listeleri-<sürüm>.txt
node tools/refdata/generate-tax-code-lists-seed.mjs tools/refdata/sources/ubltr-kod-listeleri-<sürüm>.txt
```

Betik çıktıyı doğrudan `0009_...sql` dosyasına yazar; uygulanmış bir sürümü güncellemek için çıktıyı yeni bir migration'a taşıyın.

### currency-codes

```
MIT License

Copyright (c) 2018-present Tobias Baunbæk Christensen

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
