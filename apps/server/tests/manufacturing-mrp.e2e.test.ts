/** manufacturing modülü · İhtiyaç planlaması (Modül Kitapçığı manufacturing, iş kuralı 8 ve kabul 6), satın alma ile birlikte. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CookieClient, startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
const inDays = (n: number) => new Date(Date.parse(TODAY) + n * 86_400_000).toISOString().slice(0, 10)

interface Doc {
  id: string
  version: number
  status: string
}
interface WorkOrder extends Doc {
  number: string
  variantId: string
  qtyPlanned: string
  source: string
  sourceNo: string
  plannedStart: string | null
  plannedEnd: string | null
}
interface Ref {
  kind: string
  id: string
  no: string
  qty: string
}
interface Suggestion extends Doc {
  runNo: string
  kind: string
  variantId: string
  qty: string
  neededDate: string
  startDate: string
  dueDate: string
  delayDays: number
  level: number
  order: { no: string } | null
  demands: Ref[]
  roots: Ref[]
  result: { type: string; id: string; no: string } | null
}
interface Run {
  id: string
  number: string
  trigger: string
  lateCount: number
  warnings: Array<{ kind: string; variantId: string; no: string }>
}
interface Reorder {
  variantId: string
  qty: string
  status: string
}

describe('İhtiyaç planlaması', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  let customerId: string
  let next = 0

  const run = <T = WorkOrder>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`manufacturing.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`manufacturing.${name}.v1`, input, companyId, user)
  const cmd = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)

  const product = async (name: string, over: Record<string, unknown> = {}) => {
    const p = await cmd<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', taxGroupId, canBeManufactured: true, canBePurchased: true, ...over })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const receive = async (variantId: string, qty: string) => {
    const t = await cmd<{ id: string }>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: TODAY, lines: [{ variantId, qty, unitCost: '10' }] })
    await cmd('stock.confirm-transfer.v1', { id: t.id })
    await cmd('stock.validate-transfer.v1', { id: t.id })
  }
  const bom = async (variantId: string, parts: Array<[string, string]>) => {
    const b = await run<Doc>('create-bom', {
      code: `BOM-${++next}`,
      variantId,
      revision: '1',
      kind: 'normal',
      qty: '1',
      isDefault: true,
      lines: parts.map(([part, qty]) => ({ variantId: part, qty, scrapPercent: '0' })),
    })
    await run('activate-bom', { id: b.id, version: b.version })
  }
  const open = (variantId: string, qtyPlanned: string, start: string, end: string) => run('create-work-order', { variantId, qtyPlanned, warehouseId, plannedStart: start, plannedEnd: end })
  const rule = (variantId: string, over: Record<string, unknown>) => run<Doc>('create-planning-rule', { variantId, procurement: 'auto', method: 'lot_for_lot', active: true, ...over })
  const plan = () => run<Run>('run-mrp', {})
  const suggestions = async (variantId: string, status = 'new') =>
    (await ask<{ rows: Suggestion[] }>('page-mrp-suggestions', { status, grid: { page: 1, perPage: 100, field: 'variantId', term: 'x', ids: [variantId] } })).rows
  const accept = (s: Suggestion, over: Record<string, unknown> = {}) => run<Suggestion>('accept-mrp-suggestion', { id: s.id, version: s.version, ...over })
  const settings = async (over: Record<string, unknown>) => run('update-settings', { ...(await ask<Record<string, unknown>>('get-settings')), ...over })
  const reorders = async (variantId: string) => (await q<Reorder[]>('purchase.list-reorder-suggestions.v1', {})).filter((r) => r.variantId === variantId && r.status !== 'dismissed')
  const settle = async () => expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'stock', 'purchase', 'manufacturing'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    warehouseId = (await cmd<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    const taxes = await q<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>('base.list-taxes.v1', {})
    const vat20 = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase' && t.rate.numerator * 5 === t.rate.denominator)!
    taxGroupId = (await cmd<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat20.id], purchaseTaxIds: [vat20.id] })).id
    const list = await cmd<{ id: string }>('product.create-pricelist.v1', { code: 'GENEL', name: 'Genel', currencyCode: 'TRY', isDefault: true, priority: 50 })
    await cmd('product.save-pricelist-item.v1', { pricelistId: list.id, appliesTo: 'all', price: '100' })
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    customerId = (await cmd<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['customer'] })).id
    web = new CookieClient(harness.baseUrl)
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 90_000)
  afterAll(async () => {
    await harness?.close()
  })

  it('üç seviyeli ağaçta yarı mamul için iş emri, hammadde için ikmal önerisi çıkar (kabul 6)', async () => {
    const [table, frame, steel] = [await product('Çelik masa'), await product('Çelik iskelet'), await product('Çelik profil')]
    await bom(table, [[frame, '1']])
    await bom(frame, [[steel, '4']])
    await receive(frame, '3')
    await receive(steel, '10')
    const top = await open(table, '10', inDays(20), inDays(22))

    const first = await plan()
    const [make] = await suggestions(frame)
    // 10 iskelet gerekir, 3'ü stoktadır; kalan 7 iskelete 28 profil gerekir, 10'u stoktadır.
    expect(make).toMatchObject({ kind: 'produce', qty: '7.000', runNo: first.number, delayDays: 0, demands: [{ kind: 'work_order', no: top.number }] })
    expect(make!.dueDate <= inDays(20)).toBe(true)
    const [buy] = await suggestions(steel)
    expect(buy).toMatchObject({ kind: 'buy', qty: '18.000', level: make!.level + 1, demands: [{ kind: 'planned' }], roots: [{ kind: 'work_order', no: top.number }] })
    expect(buy!.dueDate <= make!.startDate).toBe(true)

    const made = await accept(make!)
    const order = await ask<WorkOrder>('get-work-order', { id: made.result!.id })
    expect(order).toMatchObject({ variantId: frame, qtyPlanned: '7.000', source: 'mrp', sourceNo: first.number, status: 'planned', plannedEnd: make!.dueDate })
    await accept(buy!)
    await settle()
    expect(await reorders(steel)).toMatchObject([{ qty: '18', status: 'open' }])
    await expect(accept(make!)).rejects.toThrow()

    // Kabul edilenler arz sayılır; aynı ihtiyaç ikinci kez önerilmez.
    await plan()
    expect(await suggestions(frame)).toEqual([])
    expect(await suggestions(steel)).toEqual([])
    expect(await suggestions(steel, 'accepted')).toHaveLength(1)
  })

  it('en az ve kat miktarı uygulanır; ikinci öneri açık ikmal önerisine eklenir', async () => {
    const [made, part] = [await product('Raf'), await product('Raf vidası')]
    await bom(made, [[part, '1']])
    await rule(part, { minQty: '50', multipleQty: '20', leadDays: 5 })
    await open(made, '7', inDays(15), inDays(16))
    await plan()
    const [buy] = await suggestions(part)
    expect(buy).toMatchObject({ kind: 'buy', qty: '60.000' })
    expect(buy!.startDate <= inDays(10)).toBe(true)
    await accept(buy!, { qty: '7' })
    await settle()
    await open(made, '30', inDays(18), inDays(19))
    await plan()
    const [more] = await suggestions(part)
    expect(more).toMatchObject({ qty: '60.000' })
    await accept(more!)
    await settle()
    expect(await reorders(part)).toMatchObject([{ qty: '67' }])
    await expect(rule(part, {})).rejects.toThrow()
  })

  it('açık iş emri öne alınır, ertelenir ya da iptal edilir', async () => {
    const [top, sub, spare] = [await product('Gövde'), await product('Kapak'), await product('Yedek kapak')]
    const raw = await product('Kapak sacı')
    await receive(raw, '1000')
    await bom(top, [[sub, '1']])
    await bom(sub, [[raw, '1']])
    await bom(spare, [[raw, '1']])
    await open(top, '5', inDays(10), inDays(11))
    const late = await open(sub, '5', inDays(28), inDays(30))
    const needless = await open(spare, '4', inDays(5), inDays(6))
    await settings({ mrpLateSupplyDays: 60 })
    await plan()
    const [advance] = await suggestions(sub)
    expect(advance).toMatchObject({ kind: 'advance', order: { no: late.number } })
    await accept(advance!)
    expect((await ask<WorkOrder>('get-work-order', { id: late.id })).plannedEnd! <= inDays(10)).toBe(true)
    const [cancel] = await suggestions(spare)
    expect(cancel).toMatchObject({ kind: 'cancel', order: { no: needless.number } })
    await accept(cancel!)
    expect((await ask<WorkOrder>('get-work-order', { id: needless.id })).status).toBe('cancelled')
    await plan()
    expect(await suggestions(sub)).toEqual([])
    await settings({ mrpLateSupplyDays: 7 })
  })

  it('yok sayılan öneri değişmedikçe geri gelmez, yeni ihtiyaç ayrıca önerilir', async () => {
    const [made, part] = [await product('Kasa'), await product('Kasa köpüğü')]
    await bom(made, [[part, '1']])
    await open(made, '8', inDays(15), inDays(16))
    await plan()
    await run('ignore-mrp-suggestions', { ids: (await suggestions(part)).map((s) => s.id) })
    await plan()
    expect(await suggestions(part)).toEqual([])
    const [kept] = await suggestions(part, 'ignored')
    expect(await run('reopen-mrp-suggestion', { id: kept!.id })).toMatchObject({ status: 'new' })
    await run('ignore-mrp-suggestions', { ids: [kept!.id] })
    await open(made, '2', inDays(15), inDays(16))
    await plan()
    expect(await suggestions(part)).toMatchObject([{ qty: '2.000' }])
    expect(await suggestions(part, 'ignored')).toMatchObject([{ qty: '8.000' }])
  })

  it('satış tahmini üretim önerisi doğurur; gerçek sipariş tahminden düşer ve gecikme uyarısı verir', async () => {
    const [made, part] = [await product('Lamba'), await product('Ampul')]
    await bom(made, [[part, '1']])
    const period = inDays(40).slice(0, 7)
    await run('create-forecast', { variantId: made, warehouseId, active: true, lines: [{ period, qty: '30' }] })
    await expect(run('create-forecast', { variantId: made, warehouseId, active: true, lines: [{ period: 'Mart', qty: '1' }] })).rejects.toThrow()
    await plan()
    const [forecast] = await suggestions(made)
    expect(forecast).toMatchObject({ kind: 'produce', qty: '30.000', roots: [{ kind: 'forecast' }] })

    // Satın alınan ürün hemen istenirse teslim süresi yetişmez.
    const urgent = await product('Acil ampul', { canBeManufactured: false })
    const draft = await cmd<Doc>('sales.create-order.v1', { customerId, documentDate: TODAY, lines: [{ variantId: urgent, qty: '3' }] })
    const sale = await cmd<Doc & { number: string }>('sales.confirm-order.v1', { id: draft.id, version: draft.version })
    await settle()
    const done = await plan()
    expect(done.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'late', variantId: urgent, no: sale.number })]))
    expect(done.lateCount).toBeGreaterThan(0)
    expect((await suggestions(urgent))[0]).toMatchObject({ kind: 'buy', qty: '3.000' })
  })

  it('gece planlaması yalnız ayarda açıkken çalışır', async () => {
    const latest = () => ask<Run>('get-mrp-run')
    const before = await latest()
    const night = async () => {
      await harness.runSchedule('manufacturing.nightly-mrp')
      expect(await harness.drainJobs()).toMatchObject({ retried: 0, dead: 0 })
    }
    await night()
    expect((await latest()).id).toBe(before.id)
    await settings({ mrpNightly: true })
    await night()
    expect(await latest()).toMatchObject({ trigger: 'nightly' })
    await settings({ mrpNightly: false })
  })

  it('ekranlar açılır; planlama, kabul ve yok sayma ekrandan yapılır', async () => {
    const [made, part, other] = [await product('Ekran rafı'), await product('Ekran vidası'), await product('Ekran somunu')]
    await bom(made, [[part, '2'], [other, '1']])
    await open(made, '5', inDays(15), inDays(16))
    const started = await web.post('/manufacturing/mrp-runs', {})
    expect(started.status).toBe(303)
    const { id } = await ask<Run>('get-mrp-run')
    const [s] = await suggestions(part)
    const [o] = await suggestions(other)
    const profile = `mrp-profile?variantId=${part}&warehouseId=${warehouseId}`
    for (const path of ['workspace', 'settings', 'mrp-runs', `mrp-runs/${id}`, 'mrp-suggestions', 'mrp-suggestions?tab=actions', 'mrp-suggestions?tab=accepted', 'mrp-suggestions?qf=variantId&q=yok', `mrp-suggestions/${s!.id}`, 'mrp-profile', profile, 'forecasts', 'forecasts/new', 'planning-rules', 'planning-rules/new']) {
      const page = await web.get(`/manufacturing/${path}`)
      expect(page.status, path).toBe(200)
      expect(page.text, path).not.toContain('@!component')
    }
    expect((await web.get(`/manufacturing/${profile}`)).text).toContain('Planlama önerisi')
    expect((await web.get('/manufacturing/mrp-suggestions?tab=buy')).text).toContain(`pick_${s!.id}`)

    expect((await web.post('/manufacturing/mrp-suggestions/accept', { tab: 'buy' })).text).toContain('En az bir öneri seçin.')
    expect((await web.post('/manufacturing/mrp-suggestions/accept', { tab: 'buy', [`pick_${s!.id}`]: '1' })).status).toBe(303)
    expect(await suggestions(part, 'accepted')).toHaveLength(1)
    const url = `/manufacturing/mrp-suggestions/${o!.id}`
    const refused = await web.post(`${url}/accept`, { version: String(o!.version), qty: 'abc', startDate: o!.startDate, dueDate: o!.dueDate })
    expect(refused.status).toBe(422)
    expect(refused.text).toContain('sıfırdan büyük')
    expect((await web.post(`${url}/ignore`, {})).status).toBe(303)
    expect((await web.post(`${url}/reopen`, {})).status).toBe(303)
    expect((await web.post(`${url}/accept`, { version: String((await suggestions(other))[0]!.version), qty: '9', startDate: o!.startDate, dueDate: o!.dueDate })).status).toBe(303)
    expect(await suggestions(other, 'accepted')).toMatchObject([{ qty: '9.000' }])
    expect((await web.get(url)).text).toContain('İkmal önerisi satın almaya iletildi.')
  })

  it('izinler: yalnız gören kullanıcı çalıştıramaz ve kabul edemez', async () => {
    const role = await cmd<{ id: string }>('base.create-role.v1', { name: 'Plan izleyen', permissions: ['product.product.read', 'manufacturing.mrp.read'] })
    const user = await cmd<{ id: string }>('base.create-user.v1', { name: 'izleyen', email: 'izleyen@acme.test', password: 'Personel-Parola-1' })
    await cmd('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] })
    expect(await ask<Run>('get-mrp-run', {}, user.id)).toHaveProperty('number')
    await expect(run('run-mrp', {}, user.id)).rejects.toThrow()
    const { rows } = await ask<{ rows: Suggestion[] }>('page-mrp-suggestions', { status: 'new', grid: { page: 1, perPage: 50 } }, user.id)
    await expect(run('ignore-mrp-suggestions', { ids: [rows[0]!.id] }, user.id)).rejects.toThrow()
  })

  it('yeniden sipariş kuralı: üretim yolunda planlanan iş emri, satın alma yolunda ikmal önerisi açar; tekrar çalışınca çoğalmaz', async () => {
    const [box, board] = [await product('Kutu'), await product('Mukavva')]
    await bom(box, [[board, '2']])
    const reorderRule = (variantId: string, route: string) => cmd('stock.create-reorder-rule.v1', { variantId, warehouseId, minQty: '10', maxQty: '30', route })
    await reorderRule(box, 'manufacture')
    await reorderRule(board, 'buy')
    const send = async () => {
      await cmd('stock.run-replenishment.v1', {})
      await settle()
    }
    await send()
    const orders = async () => (await ask<WorkOrder[]>('list-work-orders')).filter((o) => o.variantId === box)
    expect(await orders()).toMatchObject([{ qtyPlanned: '30.000', source: 'reorder', status: 'planned' }])
    const wanted = await reorders(board)
    expect(wanted).toHaveLength(1)
    await receive(box, '4')
    await send()
    expect(await orders()).toMatchObject([{ qtyPlanned: '26.000' }])
    expect(await reorders(board)).toHaveLength(1)
  })
})
