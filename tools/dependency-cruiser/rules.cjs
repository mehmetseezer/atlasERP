/**
 * Atlas ERP mimari kuralları — dependency-cruiser yapılandırması.
 *
 * Kaynak: Mimari Kitapçığı v2.1, Bölüm 2.4 (monorepo kuralı), 3.9 (katmanlar arası
 * bağımlılık), 4.5 (modül içi import kuralları), 10.4 (mimari kural özeti).
 *
 * Katman haritası (Bölüm 3.1):
 *   L0 Shared Kernel        packages/kernel
 *   L1 Foundation           core/kernel        (config, logger, DI, execution context, clock, id, lifecycle motoru)
 *   L2 Data Infrastructure  core/data
 *   L3 Platform Services    core/messaging, core/security, core/services, core/observability
 *   L4 Application Runtime  core/runtime
 *   L5 Entrypoints          apps/server        (composition root)
 *
 * Yollar depo köküne göredir. Workspace paketleri (@atlas/*) node_modules sembolik
 * bağlantıları üzerinden gerçek yollarına çözülür, bu yüzden hem paket adıyla hem
 * göreli yolla yapılan importlar aynı kurallara takılır.
 *
 * Not: Module Runtime'ın addon'ları değişken yol ile dynamic import etmesi
 * (Bölüm 3.9 "yalnızca manifest/registry aracılığıyla") statik bir kenar üretmez
 * ve bu kurallara takılmaz. Literal yollu import('addons/...') takılır.
 *
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    /* ───────────── Genel ───────────── */
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Döngüsel bağımlılık yasaktır.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      comment: 'Çözümlenemeyen import (eksik paket ya da yanlış yol).',
      from: {},
      to: { couldNotResolve: true },
    },

    /* ───────────── Bölüm 2.4: addons ↔ core ───────────── */
    {
      name: 'addon-only-sdk-kernel',
      severity: 'error',
      comment:
        'addons/* yalnızca @atlas/sdk ve @atlas/kernel paketlerini import eder; core/, apps/ ve diğer packages/* asla (Bölüm 2.4, 4.5).',
      from: { path: '^addons/' },
      to: { path: '^(core|apps|tools)/|^packages/(?!sdk/|kernel/)' },
    },
    {
      name: 'core-not-to-addons-or-apps',
      severity: 'error',
      comment: 'core/ addons/ ve apps/ klasörlerini bilmez (Bölüm 2.4, 3.9).',
      from: { path: '^core/' },
      to: { path: '^(addons|apps)/' },
    },
    {
      name: 'packages-not-to-addons-or-apps',
      severity: 'error',
      comment: 'Paylaşılan paketler addons/ ve apps/ klasörlerini bilmez.',
      from: { path: '^packages/' },
      to: { path: '^(addons|apps)/' },
    },

    /* ───────────── Bölüm 3.1 / 3.9: Core katmanları ───────────── */
    {
      name: 'kernel-is-pure',
      severity: 'error',
      comment:
        'L0 Shared Kernel saf TypeScript’tir: başka @atlas paketi, npm paketi veya node builtin import etmez (Bölüm 3.1).',
      from: { path: '^packages/kernel/' },
      to: { pathNot: '^packages/kernel/' },
    },
    {
      name: 'sdk-not-to-core',
      severity: 'error',
      comment:
        'Module SDK core/ iç sınıflarını import etmez; aksi halde addon’lar SDK üzerinden dolaylı olarak core’a bağlanır (Bölüm 3.10).',
      from: { path: '^packages/sdk/' },
      to: { path: '^core/' },
    },
    {
      name: 'core-l1-foundation',
      severity: 'error',
      comment: 'L1 Foundation (core/kernel) yalnızca L0’a bağımlıdır; diğer core paketlerini import etmez.',
      from: { path: '^core/kernel/' },
      to: { path: '^core/(?!kernel/)' },
    },
    {
      name: 'core-l2-data',
      severity: 'error',
      comment: 'L2 Data Infrastructure (core/data) yalnızca L0–L1’e bağımlıdır.',
      from: { path: '^core/data/' },
      to: { path: '^core/(?!kernel/|data/)' },
    },
    {
      name: 'core-l3-platform-services',
      severity: 'error',
      comment: 'L3 Platform Services yalnızca L0–L3’e bağımlıdır; L4 runtime’ı import etmez.',
      from: { path: '^core/(messaging|security|services|observability)/' },
      to: { path: '^core/runtime/' },
    },

    /* ───────────── Bölüm 4.5: modül içi ve modüller arası ───────────── */
    {
      name: 'addon-cross-module-contracts-only',
      severity: 'error',
      comment: 'Başka bir modülden yalnızca addons/*/contracts/** import edilir (Bölüm 4.5, 10.4).',
      from: { path: '^addons/([^/]+)/' },
      to: { path: '^addons/[^/]+/', pathNot: '^addons/$1/|^addons/[^/]+/contracts/' },
    },
    {
      name: 'addon-contracts-only-from-adapters',
      severity: 'error',
      comment:
        'Başka modülün contracts/ klasörünü import edebilen TEK yer infrastructure/adapters/ klasörüdür (Bölüm 4.4, 4.5).',
      from: { path: '^addons/([^/]+)/', pathNot: '^addons/[^/]+/infrastructure/adapters/' },
      to: { path: '^addons/[^/]+/contracts/', pathNot: '^addons/$1/' },
    },
    {
      name: 'addon-domain-pure',
      severity: 'error',
      comment: 'domain/ yalnızca @atlas/kernel ve kendi domain/ klasörünü import eder; framework, DB ve HTTP bilmez (Bölüm 4.5).',
      from: { path: '^addons/([^/]+)/domain/' },
      to: { pathNot: '^addons/$1/domain/|^packages/kernel/' },
    },
    {
      name: 'addon-application-inward',
      severity: 'error',
      comment: 'application/ infrastructure/, presentation/ ve registration/ klasörlerini import etmez (Bölüm 4.5).',
      from: { path: '^addons/([^/]+)/application/' },
      to: { path: '^addons/$1/(infrastructure|presentation|registration)/' },
    },
    {
      name: 'addon-presentation-via-application',
      severity: 'error',
      comment: 'presentation/ yalnızca application/ ve kendi contracts/ klasörünü kullanır; domain/ ve infrastructure/ değil (Bölüm 4.5).',
      from: { path: '^addons/([^/]+)/presentation/' },
      to: { path: '^addons/$1/(domain|infrastructure|registration)/' },
    },
    {
      name: 'addon-contracts-standalone',
      severity: 'error',
      comment: 'contracts/ modülün iç katmanlarını import etmez; aksi halde iç model public yüzeye sızar (Bölüm 4.2, 4.6).',
      from: { path: '^addons/([^/]+)/contracts/' },
      to: { path: '^addons/$1/(domain|application|infrastructure|presentation|registration)/' },
    },
    {
      name: 'addon-infrastructure-not-to-presentation',
      severity: 'error',
      comment: 'infrastructure/ presentation/ klasörünü import etmez (Bölüm 4.5).',
      from: { path: '^addons/([^/]+)/infrastructure/' },
      to: { path: '^addons/$1/presentation/' },
    },
  ],

  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|build|coverage)/|^tools/dependency-cruiser/fixtures/' },
    tsPreCompilationDeps: true,
    preserveSymlinks: false,
    combinedDependencies: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types'],
      extensions: ['.ts', '.mts', '.js', '.mjs', '.cjs', '.json', '.d.ts'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
}
