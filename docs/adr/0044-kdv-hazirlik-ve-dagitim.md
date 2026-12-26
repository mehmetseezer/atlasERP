# ADR-0044: KDV hazırlık, dağıtım şablonları ve masraf merkezi raporu

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 17 (Genel muhasebe) iş kuralı 8, "Kapsam", "Raporlar"

## Bağlam

Beyannamenin satırları (oran, tevkifat ve istisna kodu) defterden okunamaz; belgelerden okunur. Defterde ise belgeden gelmeyen KDV
olabilir. Kitapçık tabloyu ve dağıtım şablonunu sayar, kaynağını ve geri alınmasını açık bırakır.

## Karar

- **Tablo finans belgelerinden, sağlaması defterden gelir.** `finance.GetVatReport` satırları beyanname bölümlerine ayrılır; 391 ve 191'in
  dönem hareketiyle fark varsa uyarı çıkar. Farkı kullanıcı elle satırla açıklar (zayi mal, KKEG, elle fiş).
- **Taslak saklanmaz, kesin tablo saklanır.** Taslak her açılışta yeniden hesaplanır; kesinleşen tablo donar. Yeniden açma sondan başa yapılır.
- **Önceki dönem devri** sırasıyla elle girilen tutar, önceki dönemin kesin tablosu, 190'ın dönem başı bakiyesidir.
- **Alışta tevkif edilen KDV** hem indirimlerde "sorumlu sıfatıyla" satırında hem 2 No.lu beyanname bölümünde görünür.
- **Beyanname gönderilmez ve GİB satır kodu yazılmaz.** Kodlar yıl içinde değişebiliyor (Mart 2026'da 507, 508, 509 eklendi); tablo CSV verir.
- **Dağıtımda sayaç yoktur.** Bir ayın yazıldığı, o aya ait geçerli fişten anlaşılır. Fiş ters kaydedilir ya da taslağı silinirse ay yeniden
  yazılabilir. Kalan aylar istenmiyorsa şablon durdurulur.
- **Elle fiş onay eşiği dağıtımda da geçerlidir:** eşikteki ay taslak açılır. Kapalı dönemin ayı atlanır ve nedeni gösterilir.
- **Masraf merkezi raporu giderin ilk yazıldığı hesapları okur** (7/A 710–780, 7/B 790–797, 6. sınıf giderler). Yansıtma, fark ve kapanış
  sayılmaz. Merkezsiz gider ayrı satırdır.

## Sonuçlar

- KDV hazırlık için `accounting.vat.manage` yanında `finance.report.read` izni de gerekir.
- Tevkifatlı satışta 391'e KDV'nin tamamı yazıldığından KDV mahsubu ile beyannamenin ödenecek tutarı, 136'da izlenen tevkifat kadar ayrışır.
- Dağıtım fişleri kendiliğinden değil, listeden ay seçilerek oluşturulur.

## Değerlendirilen alternatifler

- **Tabloyu yalnızca defterden kurmak:** oran ve kod bilgisi fiş satırında yoktur.
- **Şablonda yazılan ay sayısını tutmak:** ters kayıtta defterle ayrışırdı.
