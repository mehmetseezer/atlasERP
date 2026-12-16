# ADR-0007: SQLite → PostgreSQL geçişi

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 7.1–7.4, 7.9, 12.2

## Bağlam

SQLite3 ile başlamak kesin karardır (Faz A). Amaç PostgreSQL'e geçişi bir yeniden yazım değil,
kontrollü bir göç haline getirmektir.

## Karar

- **Üç faz:** A (SQLite, tüm geliştirme ve ilk üretim) → B (hazırlık: CI'da PostgreSQL matrisi,
  `db:check-portability` zorunlu) → C (cutover, RLS, SKIP LOCKED, LISTEN/NOTIFY).
- **Taşınabilirlik kuralları Faz A'dan itibaren zorunlu (Bölüm 7.3):** Money INTEGER minor unit +
  currency, float yasak; tarih TEXT ISO-8601 UTC; kimlik ULID (TEXT); JSON1 işlevi yok;
  `lockForUpdate()` soyutlaması; optimistic concurrency (version kolonu); belge numarası
  `core_sequences`; FTS yalnızca arama adapter'ında.
- **Dialect Adapter:** Veritabanına özgü davranış capability bayraklarıyla tek yerde toplanır
  (`supportsRls`, `supportsSkipLocked`, `supportsListenNotify`, `supportsRowLock`,
  `supportsSchemas`, `multiWriter`).
- **Geçiş aracı:** Atlas'ın kendi `db:export` (NDJSON, modül ve bağımlılık sırasıyla) ve
  `db:import --target=postgres` aracı birincil yoldur; pgloader yalnızca prova için.
- **Geçiş koşulu:** Aynı test paketi SQLite ve PostgreSQL üzerinde yeşil geçmeden Faz C'ye girilmez.
  Üretim kopyasıyla en az iki prova; satır sayısı + checksum doğrulaması; geri dönüş penceresinde
  SQLite salt-okunur arşiv korunur.

## Sonuçlar

- Faz A kodunda SQLite'a özgü yapılar (JSON1, rowid, AUTOINCREMENT, GLOB, özel PRAGMA) yasaktır.

## Değerlendirilen alternatifler

- Baştan PostgreSQL: kurulum ve test döngüsü maliyeti (SQLite-first kararıyla reddedildi).
