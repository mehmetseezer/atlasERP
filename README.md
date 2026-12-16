# Atlas ERP

Modüler, genişletilebilir ERP platformu — Modular Monolith, Clean + Hexagonal + DDD,
manifest tabanlı modül runtime'ı. Mimari: `Atlas_ERP_Mimari_Kitapcigi_v2.1` ve
[docs/adr](docs/adr/README.md).

> Bu depo yeni mimarinin iskeletidir (Yol haritası **Aşama 1 · Mimari Tanım**).
> Kernel, Module Runtime ve iş modülleri sonraki aşamalarda eklenecek.

## Gereksinimler

- Node.js ≥ 24 (`.nvmrc`)
- npm ≥ 10 (Node ile birlikte gelir)

## Komutlar

| Komut | Açıklama |
| --- | --- |
| `npm install` | Bağımlılıkları kurar |
| `npm run typecheck` | TypeScript tip denetimi |
| `npm run arch:check` | dependency-cruiser mimari kurallarını çalıştırır |
| `npm run arch:verify` | Kuralların ihlalleri gerçekten yakaladığını fixture'larla doğrular |
| `npm run arch:graph` | Bağımlılık grafiğini DOT formatında üretir |
| `npm test` | Vitest birim testleri |
| `npm run verify` | Hepsini sırayla çalıştırır |

## Yapı

```
apps/server        composition root (L5): bin/ · config/ · start/
core/              Core Platform — iş kuralı içermez
  kernel/          L1 Foundation          (@atlas/core-kernel)
  data/            L2 Data Infrastructure (@atlas/core-data)
  messaging/       L3 bus, outbox, inbox  (@atlas/core-messaging)
  security/        L3 authn, authz, company context, audit (@atlas/core-security)
  services/        L3 queue, scheduler, cache, storage, numbering, i18n (@atlas/core-services)
  observability/   L3 metrik, trace, health (@atlas/core-observability)
  runtime/         L4 discovery, manifest, registry, resolver, bus (@atlas/core-runtime)
packages/
  kernel/          L0 Shared Kernel (@atlas/kernel)
  sdk/             Module SDK (@atlas/sdk)
  ui/              Edge partial kayıt defteri (@atlas/ui)
  cli/             atlas CLI + templates/ (@atlas/cli)
  testing/         test harness (@atlas/testing)
addons/            iş modülleri
docs/adr/          mimari karar kayıtları
tools/             dependency-cruiser kuralları ve doğrulama fixture'ları
var/               çalışma verisi (git dışı)
```

## Mimari kurallar

Ayrıntılar: [`tools/dependency-cruiser/rules.cjs`](tools/dependency-cruiser/rules.cjs).

- `addons/*` yalnızca `@atlas/sdk` ve `@atlas/kernel` import eder; `core/` asla.
- `core/` `addons/` ve `apps/` klasörlerini bilmez.
- Core katmanlarında alt katman üst katmanı import edemez (L0 → L5).
- Modüller arası import yalnızca `contracts/` üzerinden ve yalnızca `infrastructure/adapters/` içinden.
- `domain/` yalnızca `@atlas/kernel` kullanır.

Mimari ihlali olan PR birleştirilemez (CI: `arch:check`).
