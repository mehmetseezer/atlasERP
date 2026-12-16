# ADR-0009: Geliştirici aracı (atlas CLI)

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 9

## Bağlam

Modül üretme, doğrulama, kurma, veritabanı, kuyruk ve güvenlik işlemleri için tek bir giriş
noktası gerekir; üretilen kodun baştan mimari kurallara uyması istenir.

## Karar

- `packages/cli` altında `atlas` CLI; Core'un iç klasörlerini değil, Module SDK ve Core public
  API'sini kullanır.
- **İki mod:** Statik (uygulama başlatılmaz; `module:new`, `make:*`, `module:validate`,
  `module:graph`, `module:pack/verify`, `arch:check`, `doctor`, `config:check`) ve runtime
  (Kernel `console` profiliyle açılır; `migrate:*`, `db:*`, `queue:*`, `schedule:*`,
  `outbox:*`, `user:*`, `company:*`, `permission:*`, `module:install/enable/upgrade`).
- **Şablonlar:** `packages/cli/templates/` (module, command, query, aggregate, value-object,
  repository, adapter, controller, validator, migration, seeder, job, partial) Bölüm 4 kurallarıyla
  birebir eşleşir.
- **Çıkış kodları:** 0 başarılı, 1 genel hata, 2 doğrulama/şema, 3 bağımlılık, 4 veritabanı,
  5 yetki reddi. Tüm komutlar `--json` destekler; loglar Core logger'ı üzerinden yazılır.
- CLI runtime komutları da permission kontrolünden geçer.

## Sonuçlar

- CLI'nin kendisi modüller gibi test edilir; Aşama 7'de tamamlanır.

## Değerlendirilen alternatifler

- Framework'ün kendi komut aracını (ace) doğrudan kullanmak: modül kurallarını ve şablonlarını
  bilmez; atlas komutları gerektiğinde onun üzerine kurulabilir.

## Uygulama notu (2026-12-16)

Kernel hata sınıflarının `exitCode` değerleri bu ADR'deki tablodan farklı (örn. NotFound 6,
Infrastructure 10). Aşama 7'de CLI yazılırken hata sınıfları bu ADR'deki kodlara (0 başarılı,
1 genel, 2 doğrulama/şema, 3 bağımlılık, 4 veritabanı, 5 yetki) eşlenecek.

