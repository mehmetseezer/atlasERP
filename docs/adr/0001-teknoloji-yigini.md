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
| Depo yapısı | pnpm workspaces monorepo |
| Mimari denetim | dependency-cruiser (`pnpm arch:check`) |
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
  ile CI'da denetlenir; `pnpm arch:verify` kuralların ihlalleri gerçekten yakaladığını
  fixture'larla kanıtlar.
- pnpm'in katı `node_modules` düzeni, `package.json`'da bildirilmemiş bir workspace
  paketinin import edilmesini engeller; bu da `not-to-unresolvable` kuralıyla yakalanır.
- better-sqlite3 senkron API'dir: ağır raporlar ayrı okuma bağlantısında veya worker
  thread'de çalıştırılmalıdır (Bölüm 7.2).
- Faz C'de PostgreSQL'e geçiş için Lucid ve Dialect Adapter (Bölüm 7.4) korunur; ayrıntılar
  ADR-0007'de.

## Değerlendirilen alternatifler

- **npm/yarn workspaces:** pnpm'in katı bağımlılık izolasyonu ve hızlı kurulumu tercih edildi.
- **Tek paket, klasör bazlı sınırlar:** Sınırlar yalnızca lint ile korunurdu; ayrı paketler
  bildirilmemiş bağımlılıkları kurulum düzeyinde de engeller.
- **Nx / Turborepo:** Aşama 1 için gereksiz soyutlama (Bölüm 1.3); ihtiyaç doğarsa eklenebilir.
