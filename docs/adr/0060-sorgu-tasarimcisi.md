# ADR-0060: Sorgu tasarımcısı: tablolar okunan kayıtlar üzerinde birleştirilir

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 02 · Module builder, Mimari Kitapçık 14.4

## Bağlam

Kullanıcı cari, sipariş ve fatura gibi farklı modüllerin kayıtlarını tek listede, raporda ya da grafikte görmek istiyor. Modüller
birbirinin tablosuna erişemez; izin ve şirket süzgeci her modülün kendi sorgusundadır.

## Karar

- **Sorgu, birleşik kaynağı olan bir sayfadır.** Tanım `builder/pages/<sayfa>.json` içindeki `joins` alanıdır. Kaydetme, izin, menü ve
  üretim var olan sayfa yolundan geçer; sorgu sayfa tasarımında geliştirilebilir.
- **SQL birleştirmesi yapılmaz.** Her tablo kendi liste sorgusuyla okunur, kayıtlar bellekte eşleştirilir (`packages/sdk` page-join).
- **Tablolardan birini görme izni yoksa sorgunun tamamı gizlenir.** Eksik satır, yanlış sonuç gibi okunur.
- **Yinelenen kayıt bir kez toplanır.** İki faturalı siparişin tutarı grupta ve genel toplamda bir kez sayılır. "Kayıt sayısı" satır sayısıdır.
- **Bağlantı önerilir, dayatılmaz.** Öneri, alanların hedefinden ve belgenin `source.id` alanından gelir; metin alanları elle eşleştirilebilir.
- **Kaynaklar modülün bağımlı olabileceği modüllerdir.** Hepsini birleştiren sorgular ayrı bir modülde ("Raporlar") durur.

## Sonuçlar

- Bağlanan tabloların bütün kayıtları okunur. Birleşim 50.000 satırı aşarsa eksik sonuç yerine uyarı gösterilir.
- Çok büyük tablolarda yazılacak rapor, modülün kendi sorgusunu gerektirir.

## Değerlendirilen alternatifler

- **Serbest SQL ya da görünüm:** hızlı olurdu, ama izin ve şirket sınırını atlardı ve modülleri tablolarına bağlardı.
