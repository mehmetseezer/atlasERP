# ADR-0006: Raporlama ve modüller arası okuma

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 7.5, 7.8

## Bağlam

Her tablonun tek sahibi vardır; diğer modüller sahibin tablolarına doğrudan erişemez.
Raporlar ise çoğu zaman birden çok modülün verisini birleştirir.

## Karar

Üç düzey:

| Düzey | Kullanım | Mekanizma |
| --- | --- | --- |
| 1. Query contract | Tekil kayıt veya küçük liste | Sahip modülün public query arayüzü |
| 2. Read model / projection | Modüller arası birleşik, sık okunan veri | Integration event'lerle beslenen, raporlama modülüne ait tablolar |
| 3. Reporting view | Ağır analitik ve ad-hoc rapor | Sahip modüllerin yayımladığı, sürümlü, salt-okunur veritabanı view'ları |

Raporlama sahip modülün iç tablolarına değil, yalnızca yayımlanmış view veya read model'lere
bağlanır. Faz A'da materialized view olmadığı için read model tablosu + olayla besleme tercih edilir.
Ağır raporlar ayrı okuma bağlantısında veya worker thread'de çalışır (better-sqlite3 senkrondur).

## Sonuçlar

- View'lar sahip modülün sözleşmesidir ve sürümlenir.

## Değerlendirilen alternatifler

- Raporların doğrudan tablolara bağlanması: modül sınırını deler, migration'ları kırılgan yapar.
