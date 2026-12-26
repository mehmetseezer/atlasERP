# ADR-0038: Bilanço, gelir tablosu ve yıl sonu kapanışı

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 17 (Genel muhasebe) iş kuralı 9, kabul 7, "Raporlar"

## Bağlam

ADR-0034 ile maliyet, amortisman ve bordro deftere yazılıyor; ama giderler 7. sınıfta duruyor, sonuç hiçbir yerde görünmüyor ve yeni
yılın bakiyeleri elle açılıyordu. Kitapçık kapanışın sonucunu verir; yansıtmayı, tabloların kapanmamış yılda ne göstereceğini, vergi
karşılığının kaynağını ve geri almanın biçimini açık bırakır.

## Karar

- **Tablolar defterden hesaplanır, saklanmaz.** Biçim 1 Sıra No.lu MSUGT'tur; düzenleyici hesaplar ve giderler ayraç içindedir.
- **Yansıtılmamış gider fonksiyonunda görünür.** Rapor ve kapanış aynı eşlemeyi kullanır; kapanış tablodaki kârı değiştirmez:

| 7. sınıf | Hedef |
| --- | --- |
| 74 / 75 / 76 / 77 / 78 | 622 / 630 / 631 / 632 / 660 |
| 71, 72, 73 | 151 |
| 7/B: 797 | 660 |
| 7/B: masraf merkezi üretim / hizmet / satış / yönetim | 151 / 622 / 631 / 632 |
| 7/B: masraf merkezi yok | 632 (790 ve 799: 151) |

- **Kapanış tek işlemde en çok altı fiştir.** 31 Aralık: (1) yansıtma ve 7'nin kapanışı (771, 761…; 7/B'de 798), (2) vergi karşılığı
  691/370 ve peşin ödenen verginin karşılık kadarı 371/193, (3) 6. sınıf → 690 → 692 → 590/591, (4) bilanço hesaplarının kapanışı.
  1 Ocak: (5) açılış, (6) 590 → 570 ya da 591 → 580.
- **Açılış fişi kırılımı korur:** cari, kasa, banka ve döviz. Kur, bakiyenin ortalamasıdır.
- **Tablolar kapanıştan etkilenmez.** Bilanço 4. fişi, gelir tablosu 3. ve 4. fişi saymaz. Mizanda kapanış fişleri istenirse hariç tutulur.
- **Vergi karşılığını kullanıcı onaylar.** Parametredeki oran ticari kâra uygulanıp önerilir; mali kâr hesaplanmaz.
- **Engeller:** yıl bitmemiş; önceki yıl kapanmamış ve açılış fişi yok; yeni yıl açılmamış ya da açılış fişi var; taslak fiş; eşlenemeyen
  olay; Aralık ya da Ocak tam kilitli; 697/698 bakiyesi; kayıt almayan hedef hesap. KDV mahsubu eksikliği ve ters bakiyeler uyarıdır.
- **Kapanan yılın on iki dönemi tam kilitlenir**, yevmiye madde numaraları kesinleşir.
- **Geri alma ters fişledir.** Yalnızca Aralık yeniden açılır. Sonraki yıl da kapalıysa önce o geri alınır; yeni yılda kayıt varsa uyarılır.
- **İzin** `accounting.year.close`'dur; kapatma ve geri alma için aynıdır.

## Sonuçlar

- Ters bakiyeler (alacaklı müşteri, borçlu satıcı) bilançonun altında listelenir, 340 ve 159'a kendiliğinden aktarılmaz.
- Üretim giderlerinin satılan mamule düşen payı 151'de kalır; ADR-0034'teki elle dağıtım kapanıştan önce yapılmalıdır.
- Kitapçıktaki `closing` ara durumu kullanılmaz: kapanış önizlenir ve tek işlemde biter.
- Kâr dağıtımı, yasal yedek ve enflasyon düzeltmesi kapsam dışıdır.

## Değerlendirilen alternatifler

- **Kapanış fişini silerek geri almak:** kesinleşmiş fiş silinmez kuralına aykırı.
- **Giderleri her ay yansıtmak:** ay ortasında tablo yine eksik kalırdı ve on iki kat fiş oluşurdu.
- **Kapanan yılın tablolarını saklamak:** defterle ayrışabilen ikinci bir kaynak olurdu.
