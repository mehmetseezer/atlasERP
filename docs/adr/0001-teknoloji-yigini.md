# ADR-0001: Teknoloji yığını

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 1.2, 2.4, 7.2, 13.1, 14.7

## Bağlam

Atlas ERP tek deploy birimi olan bir Modular Monolith'tir (Bölüm 1.2). Core, Module SDK,
CLI, ortak paketler ve iş modülleri aynı depoda yaşamalı; modül sınırları ise derleme
ve CI zamanında denetlenebilir olmalıdır. Başlangıç veritabanı kesin olarak SQLite3'tür
(Faz A); PostgreSQL'e geçiş sonraki fazdır (Bölüm 7).

## Karar

| Alan | Seçim |
| --- | --- |
| Çalışma ortamı | Node.js ≥ 24 (AdonisJS 7 gereksinimi), ESM (`"type": "module"`) |
| Dil | TypeScript (strict, `erasableSyntaxOnly`) |
| Backend çatısı | AdonisJS 7 |
| Şablon motoru | Edge.js 6 (tek render yolu — ADR-0011) |
| ORM / sorgu | Lucid |
| Veritabanı sürücüsü | better-sqlite3 (Faz A); Faz C'de PostgreSQL sürücüsü |
| Doğrulama | @vinejs/vine |
| Güvenlik | @adonisjs/shield, @adonisjs/auth, @adonisjs/session |
| Depo yapısı | npm workspaces monorepo |
| Mimari denetim | dependency-cruiser (`npm run arch:check`) |
| Birim test | Vitest (Bölüm 10.1) |

Monorepo düzeni (Bölüm 2.4):

```
apps/server        composition root (L5): http · worker · console profilleri
core/*             Core Platform, iş kuralı içermez; her alt klasör ayrı paket (@atlas/core-*)
packages/kernel    L0 Shared Kernel (@atlas/kernel)
packages/sdk       Module SDK (@atlas/sdk)
packages/ui        Edge partial kayıt defteri (@atlas/ui)
packages/cli       atlas CLI + templates/ (@atlas/cli)
packages/testing   test harness (@atlas/testing)
addons/*           iş modülleri
docs/adr           mimari kararlar
tools/             dependency-cruiser yapılandırması, CI betikleri
var/               çalışma verisi (git dışı): atlas.db, yedekler, depolama
```

Core alt klasörlerinin katman eşlemesi (Bölüm 3.1, 3.9): L0 `packages/kernel`,
L1 `core/kernel` (Foundation: config, logger, DI, execution context, clock, id, jenerik
lifecycle motoru), L2 `core/data`, L3 `core/messaging|security|services|observability`,
L4 `core/runtime`, L5 `apps/server`. Alt katman üst katmanı import edemez.

Workspace paketleri derleme adımı olmadan kaynak `.ts` dosyalarını `exports` ile açar;
göreli importlar `.ts` uzantısıyla yazılır (`allowImportingTsExtensions`). TypeScript
6.x kullanılır (AdonisJS 7 ve dependency-cruiser'ın TypeScript API'sine dayanması nedeniyle
henüz 7.x değil).

## Sonuçlar

- `addons/*` yalnızca `@atlas/sdk` ve `@atlas/kernel` paketlerini import eder; `core/`
  addon'ları bilmez. Bu ve Bölüm 3.9 / 4.5 kuralları `tools/dependency-cruiser/rules.cjs`
  ile CI'da denetlenir; `npm run arch:verify` kuralların ihlalleri gerçekten yakaladığını
  fixture'larla kanıtlar.
- npm workspaces paketleri kök `node_modules` altına hoist eder; bu yüzden `package.json`'da
  bildirilmemiş bir workspace paketi de çözümlenebilir. Sınırları kurulum düzeyi değil,
  `arch:check` kuralları korur. Workspace bağımlılıkları `"*"` sürümüyle bildirilir.
- better-sqlite3 senkron API'dir (Lucid altında da): ağır raporlar ayrı okuma bağlantısında veya worker
  thread'de çalıştırılmalıdır (Bölüm 7.2).
- Faz C'de PostgreSQL'e geçiş için Lucid ve Dialect Adapter (Bölüm 7.4) korunur; ayrıntılar
  ADR-0007'de.

## Uygulama notu: Lucid geçişi (2026-12-16)

İlk uygulamada veri katmanı doğrudan better-sqlite3 üzerine yazılmıştı. Proje sahibinin kararıyla
bu ADR'deki "ORM / sorgu: Lucid" satırına uyuldu:

- `SqliteDatabaseManager` bir Lucid `Database` örneği açar: tek bağlantılı yazma havuzu
  (`atlas`) ve salt-okunur okuma havuzu (`atlas_read`). PRAGMA'lar her bağlantıda uygulanır.
- Yazma transaction'ları `BEGIN IMMEDIATE` ile başlar (Knex'in better-sqlite3 istemcisinde
  transaction sınıfı bu davranış için genişletilir), uygulama içi yazma kilidi korunur.
- Unit of Work bir Lucid transaction'ı taşır; `SqlConnection` (Core içi ham SQL) ve
  `TableGateway` aynı transaction'ı kullanır, API asenkrondur.
- `ScopedModelAdapter`, Lucid model adapter'ını genişletir: aktif transaction'ı örtük taşır,
  company_id kapsamını ve `version` ile optimistic concurrency'yi uygular.
- Modül migration'ları `.sql` ya da Knex schema builder ile (`defineMigration`) yazılabilir.
- Node'un yerleşik TypeScript desteği dekoratörleri çalıştırmadığı için model kolonları
  `defineModel()` ile bildirilir.

## Değerlendirilen alternatifler

- **pnpm workspaces:** Kitapçık v2.1'de önerilen buydu. Proje sahibi araç zincirini sade tutmak
  için npm workspaces'i seçti (2026-12-16); pnpm'in katı izolasyonunun yerini `arch:check` alır.
- **Tek paket, klasör bazlı sınırlar:** Sınırlar yalnızca lint ile korunurdu; ayrı paketler
  bildirilmemiş bağımlılıkları kurulum düzeyinde de engeller.
- **Nx / Turborepo:** Aşama 1 için gereksiz soyutlama (Bölüm 1.3); ihtiyaç doğarsa eklenebilir.
