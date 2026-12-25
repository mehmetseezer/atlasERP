# ADR-0015: Uygulama katmanında SDK ve kapsamlı tablo erişimi

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Mimari Kitapçığı v2.1, Bölüm 4.3, 4.4 ve 4.5

## Bağlam

Kitapçık 4.5, `application/` klasörünün yalnızca `domain/`, kendi port ve sözleşmeleri ile
`packages/kernel` paketini kullanmasını ister. 4.3 ve 4.4 de kalıcılığı `application/ports` arayüzü,
`infrastructure/persistence` repository'si ve mapper üzerinden kurar.

Bugünkü modüllerde uygulama katmanı `@atlas/sdk` paketini de import eder: işleyici kayıt tipleri
(`CommandHandlerRegistration`), girdi okuyucu (`InputReader`) ve kapsamlı tablo arayüzü
(`ScopedTable`). İşleyiciler satırları repository olmadan bu arayüzle okur ve yazar. Module builder da
aynı kalıbı üretir.

## Karar

- `application/` `@atlas/sdk` kullanabilir. SDK çatıdan bağımsız arayüzlerdir; `core/`, AdonisJS ve
  Lucid import edilemez (dependency-cruiser ve ESLint denetler).
- Tek tabloya eşitlikle erişen kayıtlarda `ScopedTable` repository portunun yerine geçer: şirket
  kapsamını, sürüm denetimini ve transaction'ı o uygular. Tabloyu `infrastructure/tables.ts` verir.
- Birden çok tabloyu tek kural altında yazan ya da başka modülü tüketen kod için port ve adapter
  zorunluluğu sürer.
- `domain/` saf kalır: yalnızca `@atlas/kernel`.

## Sonuçlar

- Modül başına onlarca aktarma dosyası yazılmaz (Bölüm 1.3, "gereksiz soyutlama yok").
- İşleyici testleri sahte `ScopedTable` ya da gerçek SQLite ister.
- Eşitlik dışındaki sorgular (sayfalama, önekle arama) `ScopedTable` arayüzüne eklenir; modül ham
  sorgu yazmaz.

## Değerlendirilen alternatifler

- **Kitapçıktaki repository ve mapper katmanı:** 14 modülün tamamının yeniden yazılmasını gerektirir;
  aynı korumayı `ScopedTable` sağladığı için kazancı düşüktür.
