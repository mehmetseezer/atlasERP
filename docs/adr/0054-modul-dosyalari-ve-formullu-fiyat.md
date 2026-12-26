# ADR-0054: Modülün kendi dosyaları ve formüllü fiyat

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 12 (Ürün); Mimari Kitapçığı v2.1, 4.4

## Bağlam

Ürün görseli kaydın alanıdır, ama dosya deposuna yalnızca Ekler paneli yazabiliyordu. Fiyat listesinde her fiyat elle giriliyordu.

## Karar

- **Handler `ctx.files` ile dosya yazar ve okur.** Dosya, yazan modülün adıyla saklanır; modül yalnızca kendi dosyasına erişir. Sorgu dosya
  yazamaz. Kaydı görme yetkisini handler denetler.
- **Fiyat satırı sabit, liste fiyatından ya da maliyetten yüzdeyle olabilir.** Formül okunurken hesaplanır, saklanan tutar değildir;
  yuvarlama adımı satırdadır.
- **Toplu fiyat değişikliği önce önizlenir,** sonra tek işlemde uygulanır.

## Sonuçlar

- `core_files` tablosuna `owner` kolonu eklendi; önceki dosyalarda boştur ve modül erişimine kapalıdır.
- Maliyeti olmayan ürünün maliyetten hesaplanan fiyatı yoktur.

## Değerlendirilen alternatifler

- **Görseli Ekler üzerinden seçmek:** eki silen kullanıcı ürünün görselini de kaldırırdı.
- **Formülün sonucunu saklamak:** maliyet değişince fiyat eski kalırdı.
