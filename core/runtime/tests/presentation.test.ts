import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConflictError, ValidationError } from '@atlas/kernel'
import { respond, type ModuleManifest, type RouteDefinition } from '@atlas/sdk'
import { PresentationRegistry } from '../src/index.ts'

function manifest(overrides: Partial<ModuleManifest> = {}): ModuleManifest {
  return {
    id: 'sales',
    name: 'Sales',
    version: '1.0.0',
    entry: './index.ts',
    trust: 'internal',
    platform: { core: '^1.0.0', sdk: '^1.0.0' },
    dependencies: { required: {}, optional: {} },
    capabilities: ['routes', 'navigation', 'views'],
    data: { tablePrefix: 'sales_', tables: [] },
    events: { publishes: [], subscribes: [] },
    permissions: ['sales.order.read', 'sales.order.create'],
    ...overrides,
  }
}

const page = (overrides: Partial<RouteDefinition> = {}): RouteDefinition => ({
  method: 'GET',
  path: '/orders',
  name: 'orders.index',
  access: { permission: 'sales.order.read' },
  handle: () => respond.view('sales::orders/index'),
  ...overrides,
})

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('PresentationRegistry — route kaydı (Aşama 4)', () => {
  it('route’u modül namespace’iyle kaydeder', () => {
    const registry = new PresentationRegistry()
    const http = registry.httpFor(manifest())
    expect(http.prefix).toBe('/sales')
    http.route(page())
    http.route(page({ path: '/', name: 'home' }))
    http.route(page({ method: 'POST', path: '/orders/:id', name: 'orders.update', access: { permission: 'sales.order.create' } }))
    expect(registry.routes().map((r) => `${r.method} ${r.path} ${r.name}`)).toEqual([
      'GET /sales/orders sales.orders.index',
      'GET /sales sales.home',
      'POST /sales/orders/:id sales.orders.update',
    ])
  })

  it('permission veya açık public bildirimi olmayan route’u reddeder (deny-by-default)', () => {
    const http = new PresentationRegistry().httpFor(manifest())
    expect(() => http.route(page({ access: undefined as never }))).toThrow(ValidationError)
    expect(() => http.route(page({ access: {} as never }))).toThrow(/deny-by-default/)
    expect(() => http.route(page({ access: { public: false } as never }))).toThrow(ValidationError)
  })

  it('manifest’te bildirilmemiş izni reddeder', () => {
    const http = new PresentationRegistry().httpFor(manifest())
    expect(() => http.route(page({ access: { permission: 'sales.order.delete' } }))).toThrow(/bildirilmemiş/)
    expect(() => http.route(page({ access: { permission: 'stock.move.read' } }))).toThrow(ValidationError)
  })

  it('"routes" kabiliyeti olmadan kayıt yapılamaz', () => {
    const http = new PresentationRegistry().httpFor(manifest({ capabilities: [] }))
    expect(() => http.route(page())).toThrow(/routes/)
  })

  it('geçersiz yolu ve çakışmaları reddeder', () => {
    const registry = new PresentationRegistry()
    const http = registry.httpFor(manifest())
    expect(() => http.route(page({ path: 'orders' }))).toThrow(ValidationError)
    expect(() => http.route(page({ path: '/../base' }))).toThrow(ValidationError)
    http.route(page({ path: '/orders/:id', name: 'orders.show' }))
    expect(() => http.route(page({ path: '/orders/:orderId', name: 'orders.other' }))).toThrow(ConflictError)
    expect(() => http.route(page({ path: '/x', name: 'orders.show' }))).toThrow(ConflictError)
  })

  it('public route’ları ayrıca listeler (PDF 3.7)', () => {
    const registry = new PresentationRegistry()
    const http = registry.httpFor(manifest())
    http.route(page())
    http.route(page({ path: '/status', name: 'status', access: { public: true } }))
    expect(registry.publicRoutes().map((r) => r.name)).toEqual(['sales.status'])
  })

  it('dışarıya açık bağlantı yalnızca modülün kendi kaydına, ":token" içeren yolda verilir', () => {
    const registry = new PresentationRegistry()
    const http = registry.httpFor(manifest())
    const link = (over: Record<string, unknown> = {}) => page({ path: '/forms/:token', name: 'form', access: { publicLink: 'sales.form' }, ...over })
    expect(() => http.route(link({ access: { publicLink: 'crm.form' } }))).toThrow(/kendi kayıt türüne/)
    expect(() => http.route(link({ path: '/forms/:id' }))).toThrow(/:token/)
    expect(() => http.route(link({ uploads: true }))).toThrow(/dosya almaz/)
    http.route(link())
    expect(registry.publicRoutes().map((r) => r.name)).toEqual(['sales.form'])
  })

  it('removeOwner tüm kayıtları geri alır', () => {
    const registry = new PresentationRegistry()
    registry.httpFor(manifest()).route(page())
    registry.navigationFor(manifest()).add({ id: 'orders', label: 'Siparişler', route: 'orders.index' })
    registry.removeOwner('sales')
    expect(registry.routes()).toEqual([])
    expect(registry.navigation()).toEqual([])
    registry.httpFor(manifest()).route(page())
  })
})

describe('PresentationRegistry — navigation ve views', () => {
  it('navigation öğesi route’un iznini devralır', () => {
    const registry = new PresentationRegistry()
    registry.httpFor(manifest()).route(page())
    registry.navigationFor(manifest()).add({ id: 'orders', label: 'Siparişler', icon: 'ti ti-list', route: 'orders.index' })
    const [item] = registry.navigation()
    expect(item).toMatchObject({ id: 'sales.orders', permission: 'sales.order.read', label: 'Siparişler' })
    expect(item!.route.path).toBe('/sales/orders')
  })

  it('kayıtlı olmayan ya da parametreli route’a bağlanmayı reddeder', () => {
    const registry = new PresentationRegistry()
    registry.httpFor(manifest()).route(page({ path: '/orders/:id', name: 'orders.show' }))
    const nav = registry.navigationFor(manifest())
    expect(() => nav.add({ id: 'x', label: 'X', route: 'missing' })).toThrow(/kayıtlı olmayan/)
    expect(() => nav.add({ id: 'y', label: 'Y', route: 'orders.show' })).toThrow(/parametresiz/)
  })

  it('menu verilen öğe o adlı gruba taşınır; yoksa grup açılır, boşalan grup kalkar', () => {
    const registry = new PresentationRegistry()
    registry.httpFor(manifest()).route(page())
    const leaf = (id: string, menu?: string) => ({ id, label: id, icon: 'ti ti-list', route: 'orders.index', ...(menu ? { menu } : {}) })
    const group = (id: string, label: string, children: ReturnType<typeof leaf>[]) => ({ id, label, route: 'orders.index', children })
    registry.navigationFor(manifest()).add({
      id: 'sales', label: 'Satış', route: 'orders.index',
      children: [group('main', 'Çalışma alanları', [leaf('home')]), group('records', 'Kayıtlar', [leaf('a', 'Kurulum'), leaf('b', 'Çalışma alanları'), leaf('c', 'Kurulum')])],
    })
    expect(registry.navigation()[0]!.children.map((g) => [g.label, g.children.map((x) => x.label)])).toEqual([
      ['Çalışma alanları', ['home', 'b']],
      ['Kurulum', ['a', 'c']],
    ])
  })

  it('"navigation" kabiliyeti olmadan kayıt yapılamaz', () => {
    const registry = new PresentationRegistry()
    registry.httpFor(manifest({ capabilities: ['routes'] })).route(page())
    expect(() =>
      registry.navigationFor(manifest({ capabilities: ['routes'] })).add({ id: 'o', label: 'O', route: 'orders.index' })
    ).toThrow(/navigation/)
  })

  it('svg ikonu yalnızca modülün kendi klasöründeki icon.svg olabilir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-icon-'))
    dirs.push(dir)
    const registry = new PresentationRegistry()
    registry.httpFor(manifest()).route(page())
    const nav = registry.navigationFor(manifest())
    const item = { id: 'orders', label: 'Siparişler', route: 'orders.index' }
    registry.registerIcon(manifest(), dir)
    expect(() => nav.add({ ...item, icon: 'svg:sales' })).toThrow(/icon\.svg/)
    writeFileSync(join(dir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    registry.registerIcon(manifest(), dir)
    expect(() => nav.add({ ...item, icon: 'svg:stock' })).toThrow(/icon\.svg/)
    nav.add({ ...item, icon: 'svg:sales' })
    expect(registry.icon('sales')?.path).toBe(join(dir, 'icon.svg'))
    registry.removeOwner('sales')
    expect(registry.icon('sales')).toBeUndefined()
  })

  it('"views" kabiliyetinde resources/views klasörünü modül diski olarak kaydeder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-views-'))
    dirs.push(dir)
    const registry = new PresentationRegistry()
    expect(() => registry.registerViews(manifest(), dir)).toThrow(/resources\/views/)
    mkdirSync(join(dir, 'resources', 'views'), { recursive: true })
    registry.registerViews(manifest(), dir)
    expect(registry.views()).toEqual([{ owner: 'sales', disk: 'sales', path: join(dir, 'resources', 'views') }])
    registry.registerViews(manifest({ id: 'stock', capabilities: [] }), dir)
    expect(registry.views()).toHaveLength(1)
  })
})

describe('PresentationRegistry — ana sayfa bileşenleri (ADR-0035)', () => {
  const widget = (overrides: Record<string, unknown> = {}) =>
    ({ id: 'today', kind: 'stat', title: 'Bugün', description: '', icon: 'ti ti-chart-bar', permission: 'sales.order.read', load: async () => ({ value: '1' }), ...overrides }) as never

  it('bileşeni modül adıyla kaydeder, modülle birlikte kaldırır', () => {
    const registry = new PresentationRegistry()
    registry.widgetsFor(manifest()).define(widget({ permission: ['sales.order.read', 'sales.order.create'] }))
    expect(registry.widgets().map((w) => [w.id, w.permissions])).toEqual([['sales.today', ['sales.order.read', 'sales.order.create']]])
    registry.removeOwner('sales')
    expect(registry.widgets()).toEqual([])
  })

  it('izinsiz, bildirilmemiş izinli, yinelenen ve kabiliyetsiz bileşeni reddeder', () => {
    const widgets = new PresentationRegistry().widgetsFor(manifest())
    expect(() => widgets.define(widget({ permission: [] }))).toThrow(/deny-by-default/)
    expect(() => widgets.define(widget({ permission: 'finance.invoice.read' }))).toThrow(/bildirilmemiş bir izin/)
    expect(() => widgets.define(widget({ id: 'Bugün' }))).toThrow(ValidationError)
    widgets.define(widget())
    expect(() => widgets.define(widget())).toThrow(ConflictError)
    expect(() => new PresentationRegistry().widgetsFor(manifest({ capabilities: ['routes'] })).define(widget())).toThrow(/navigation/)
  })
  it('hızlı işlem route’un iznini taşır, sıralanır ve modülle birlikte kalkar; bilinmeyen ya da herkese açık route’u reddeder', () => {
    const registry = new PresentationRegistry()
    const http = registry.httpFor(manifest())
    http.route(page())
    http.route(page({ path: '/orders/new', name: 'orders.new', access: { permission: 'sales.order.create' } }))
    http.route(page({ path: '/open', name: 'open', access: { public: true } }))
    const widgets = registry.widgetsFor(manifest())
    widgets.action({ label: 'Siparişler', route: 'orders.index', order: 20 })
    widgets.action({ label: 'Yeni sipariş', route: 'orders.new', order: 10 })
    expect(registry.quickActions().map((a) => [a.label, a.path, a.permission])).toEqual([
      ['Yeni sipariş', '/sales/orders/new', 'sales.order.create'],
      ['Siparişler', '/sales/orders', 'sales.order.read'],
    ])
    expect(() => widgets.action({ label: 'Yok', route: 'orders.gone', order: 1 })).toThrow(ValidationError)
    expect(() => widgets.action({ label: 'Açık', route: 'open', order: 1 })).toThrow(/izin istemeli/)
    registry.removeOwner('sales')
    expect(registry.quickActions()).toEqual([])
  })
})
