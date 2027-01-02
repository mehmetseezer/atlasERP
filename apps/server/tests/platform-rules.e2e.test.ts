/**
 * Mimari Kitapçık 7.6, 8.6 ve 8.13 kapıları, bütün iş modüllerinde: şirket yalıtımı, modül
 * sözleşmesi, herkese açık uçların listesi ve yetki matrisi (route × izinsiz kullanıcı).
 * Yeni modül kendiliğinden kapsanır.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DataTokens } from '@atlas/core-data'
import { MessagingTokens } from '@atlas/core-messaging'
import { RuntimeTokens } from '@atlas/core-runtime'
import { checkModuleContracts, checkTenantIsolation } from '@atlas/testing'
import { DEV_USER_ID } from '../http/dev_login.ts'
import { createApplication, type Application } from '../start/kernel.ts'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADDONS = join(import.meta.dirname, '../../../addons')
const MODULES = readdirSync(ADDONS).filter((id) => existsSync(join(ADDONS, id, 'module.json')))

/** Önce bağımlılıklar gelecek biçimde sıralı modüller. */
function dependencyOrder(): string[] {
  const order: string[] = []
  const visit = (id: string) => {
    if (order.includes(id)) return
    const manifest = JSON.parse(readFileSync(join(ADDONS, id, 'module.json'), 'utf8')) as { dependencies: { required?: object; optional?: object } }
    for (const dep of Object.keys({ ...manifest.dependencies.required, ...manifest.dependencies.optional })) visit(dep)
    order.push(id)
  }
  MODULES.forEach(visit)
  return order
}

/** Oturumsuz ziyaretçiye açılan sayfalar (ADR-0042). Ekleme yapmak bilinçli bir karardır. */
const PUBLIC_LINK_ROUTES: readonly string[] = ['GET /crm/forms/:token', 'GET /logistics/driver/:token', 'GET /logistics/track/:token', 'POST /crm/forms/:token', 'POST /logistics/driver/:token']

/**
 * İzin istemeden çağrılabilen komut ve sorgular (PDF 3.7: "ayrıca listelenir").
 * Çoğu ortak ana veri okumasıdır. `edocument.assign-document` yalnızca faturayı kesinleştiren
 * işlemin içinden çağrılır; yetkiyi finans denetler. Ekleme yapmak bilinçli bir karardır.
 */
const PUBLIC_HANDLERS: readonly string[] = [
  'command edocument.assign-document.v1',
  'query accounting.is-period-open.v1',
  'query base.compute-payment-schedule.v1',
  'query base.convert-money.v1',
  'query base.convert-quantity.v1',
  'query base.get-company-logo.v1',
  'query base.get-company-settings.v1',
  'query base.get-currency-rate.v1',
  'query base.get-payment-term.v1',
  'query base.get-tax-office.v1',
  'query base.get-tax.v1',
  'query base.get-uom.v1',
  'query base.get-withholding-limit.v1',
  'query base.list-banks.v1',
  'query base.list-cities.v1',
  'query base.list-colleagues.v1',
  'query base.list-countries.v1',
  'query base.list-currencies.v1',
  'query base.list-currency-rate-history.v1',
  'query base.list-currency-rates.v1',
  'query base.list-districts.v1',
  'query base.list-incoterms.v1',
  'query base.list-payment-terms.v1',
  'query base.list-tax-codes.v1',
  'query base.list-tax-exemptions.v1',
  'query base.list-tax-offices.v1',
  'query base.list-taxes.v1',
  'query base.list-uom-categories.v1',
  'query base.list-uoms.v1',
  'query base.list-withholding-limits.v1',
  'query base.list-withholding-types.v1',
  'query base.next-sequence-preview.v1',
  'query base.resolve-taxes.v1',
  'query edocument.check-invoice-cancel.v1',
  'query edocument.is-einvoice-user.v1',
  'query hr.get-work-calendar.v1',
  'query hr.list-absent-users.v1',
  'query quality.find-shipment-hold.v1',
  'query quality.needs-receipt-inspection.v1',
  'query sales.list-team-members.v1',
]

/** Ortak yan paneli olmayan kayıt sayfaları: tek kayıtlı ayarlar, küçük tanımlar, hesap ekstreleri her planlamada yeniden yazılan öneriler ve kullanıcı kaydının yetki sayfası. */
const NO_RECORD_PANEL: readonly string[] = [
  'accounting.cost-centers.show',
  'accounting.mapping.show',
  'accounting.vat-offsets.show',
  'base.access.show',
  'base.banks.show',
  'example.demo.orders.show',
  'manufacturing.mrp-suggestions.show',
  'product.attributes.show',
  'product.categories.show',
  'product.tax-groups.show',
  'stock.products.show',
]
/** Görünüm seçicisi olmayan `.index` sayfaları: çalışma alanı, ayar, hesaplama ve rapor ekranları. */
const NO_LIST_VIEWS: readonly string[] = [
  'accounting.periods.index',
  'base.access.index',
  'base.audit.index',
  'base.geo.index',
  'base.modules.index',
  'base.settings.index',
  'contacts.consents.index',
  'crm.follow-ups.index',
  'example.notes.index',
  'finance.aging.index',
  'finance.collections.index',
  'finance.partners.index',
  'finance.payables.index',
  'finance.payment-requests.index',
  'finance.returns.index',
  'fleet.reports.index',
  'helpdesk.satisfaction.index',
  'hr.document-gaps.index',
  'hr.leave-balances.index',
  'hr.organization.index',
  'hr.sgk-filings.index',
  'hr.shift-plan.index',
  'payroll.my-slips.index',
  'payroll.recurring-items.index',
  'payroll.reports.index',
  'pos.reports.index',
  'pos.terminal.index',
  'project.billing.index',
  'project.budgets.index',
  'project.capacity.index',
  'project.gantt.index',
  'project.profitability.index',
  'purchase.billing.index',
  'purchase.pool.index',
  'purchase.reorder.index',
  'purchase.reports.index',
  'sales.billing.index',
  'sales.terms.index',
  'stock.period-locks.index',
  'stock.replenishment.index',
  'stock.work.index',
]

describe('platform kuralları bütün modüllerde', () => {
  let dir: string
  let app: Application

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-rules-'))
    const open = async () => {
      const created = createApplication({ profile: 'console', env: { ATLAS_DB_FILE: join(dir, 'atlas.db'), LOG_LEVEL: 'fatal', NODE_ENV: 'test', APP_KEY: 'platform-kurallari-test-anahtari' } })
      await created.kernel.boot()
      return created
    }
    const first = await open()
    for (const id of dependencyOrder()) {
      await first.modules().install(id)
      await first.modules().enable(id)
    }
    await first.kernel.shutdown()
    app = await open()
  }, 120_000)

  afterAll(async () => {
    await app?.kernel.shutdown()
    rmSync(dir, { recursive: true, force: true })
  })

  const records = () => app.modules().registry.all()

  it('her modül açılır', () => {
    expect(records().filter((r) => r.state !== 'READY').map((r) => `${r.id}: ${r.failure?.reason ?? r.state}`)).toEqual([])
  })

  it('şirket kapsamlı hiçbir tabloda başka şirketin kaydına erişilemez (7.6)', async () => {
    const tables = records().flatMap((r) => r.manifest?.data.tables ?? [])
    const report = await checkTenantIsolation({ tx: app.container.resolve(DataTokens.Transactions), context: app.context, tables })
    expect(report.leaks).toEqual([])
    expect(report.checked).toEqual(tables.filter((t) => t.scope === 'company').map((t) => t.name))
    expect(report.checked.length).toBeGreaterThan(100)
  })

  it('komut, sorgu, sayfa ve olay kayıtları manifestle tutarlı (5.7)', () => {
    const events = app.container.resolve(MessagingTokens.Events)
    const sources = {
      handlers: app.bus().handlers(),
      publishers: events.publishers(),
      subscribers: events.subscribers(),
      routes: app.container.resolve(RuntimeTokens.Presentation).routes(),
    }
    expect(records().flatMap((r) => checkModuleContracts({ manifest: r.manifest!, ...sources }).errors)).toEqual([])
  })

  it('her kayıt sayfasında yan panel, her listede görünüm seçici vardır (Modül Kitapçığı 02, kural 4 ve 5)', () => {
    const routes = app.container.resolve(RuntimeTokens.Presentation).routes().filter((r) => r.method === 'GET')
    const without = (pattern: RegExp, key: 'record' | 'list') =>
      routes.filter((r) => pattern.test(`${r.name} ${r.path}`) && !r.definition[key]).map((r) => r.name).sort()
    // Cari altındaki adres, kişi ve banka hesabı carinin panelindedir.
    expect(without(/^(?!.*:id\/).*\.show .*\/:id$/, 'record')).toEqual(NO_RECORD_PANEL)
    expect(without(/^(?!.*workspace).*\.index /, 'list')).toEqual(NO_LIST_VIEWS)
  })

  it('izin istemeyen komut ve sorgular yalnızca listelenenlerdir (3.7)', () => {
    const open = app.bus().handlers().filter((h) => 'public' in h.access)
    expect(open.map((h) => `${h.kind} ${h.name}`).sort()).toEqual(PUBLIC_HANDLERS)
  })

  it('dışarıya açık bağlantılar yalnızca listelenenlerdir (ADR-0042)', () => {
    const routes = app.container.resolve(RuntimeTokens.Presentation).routes().filter((r) => 'publicLink' in r.definition.access)
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual(PUBLIC_LINK_ROUTES)
  })
})

describe('yetki matrisi (8.13)', () => {
  let harness: HttpHarness

  beforeAll(async () => {
    harness = await startHttpApp({
      memberships: { [DEV_USER_ID]: ['co-A'] },
      installModules: dependencyOrder(),
      env: { RATE_LIMIT_PER_MINUTE: '100000' },
    })
    await harness.setIdentity(DEV_USER_ID, [])
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('oturumsuz kullanıcı ve izni olmayan kullanıcı hiçbir modül ucuna erişemez', async () => {
    const routes = await harness.moduleRoutes()
    expect(routes.length).toBeGreaterThan(500)
    const anonymous = harness.client()
    const powerless = harness.client()
    await powerless.devLogin()
    const allowed: string[] = []
    for (const route of routes) {
      const path = route.path.replace(/:[a-zA-Z]+\??/g, '01ARZ3NDEKTSV4RRFFQ69G5FAV')
      const call = (client: typeof powerless) =>
        route.method === 'GET' ? client.get(path, { accept: 'application/json' }) : client.post(path, {}, { accept: 'application/json' })
      const [guest, user] = [await call(anonymous), await call(powerless)]
      if (PUBLIC_LINK_ROUTES.includes(`${route.method} ${route.path}`)) {
        // Oturum aranmaz; geçerli anahtar olmadan sayfa yoktur.
        expect([guest.status, user.status]).toEqual([404, 404])
        continue
      }
      if (![401, 419].includes(guest.status)) allowed.push(`oturumsuz ${guest.status} ${route.method} ${route.path}`)
      if (user.status !== 403) allowed.push(`izinsiz ${user.status} ${route.method} ${route.path}`)
    }
    expect(allowed).toEqual([])
  }, 120_000)
})
