# ADR-0010: Custom field modeli

- **Durum:** Açık
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 11.2, 13.1, 13.2

## Bağlam

Kurumlar modüllerin kayıtlarına (örn. Product) ek alan eklemek ister. Bu bir extension point'tir
ve şirket kapsamı, doğrulama, arama ve taşınabilirlik kurallarını etkiler.

## Önerilen yön

- Tipli ve company kapsamlı alan eklentisi (kitapçıktaki önerilen karar).
- JSON1 işlevleri kullanılmaz (Bölüm 7.3); JSON içinde sorgu gerekiyorsa ayrı kolon/tablo.

## Açık sorular (Bölüm 13.2)

- Desteklenecek alan tipi kümesi.
- Arama ve indeksleme stratejisi.

Bu ADR, sorular yanıtlanana kadar karar içermez.
