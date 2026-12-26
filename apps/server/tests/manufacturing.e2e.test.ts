/** manufacturing modülü (Modül Kitapçığı manufacturing, MVP). "kabul N" işaretli; kabul 6 (MRP) kitapçıkta v1.1'dedir. */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CookieClient, startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Personel-Parola-1'
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Doc {
  id: string
  version: number
  status: string
}
interface WorkOrder extends Doc {
  number: string
  bomId: string
  routingId: string | null
  qtyPlanned: string
  qtyProduced: string | null
  qtyScrapped: string | null
  source: string
  sourceNo: string
  plannedEnd: string | null
}
interface Production {
  materials: Array<{ id: string; variantId: string; operationNo: number | null; required: string; reserved: string; consumed: string; missing: string }>
  operations: Array<{ id: string; sequence: number; status: string; workcenterStopped: boolean; standardMinutes: string; actualMinutes: string }>
  reports: Array<{ qty: string; lotNo: string; transferNo: string }>
  cost: { standardUnitCost: string; materialCost: string; operationCost: string; overheadCost: string; totalCost: string; actualUnitCost: string | null; final: boolean } | null
}
interface Bom extends Doc {
  code: string
}

describe('Üretim', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  let customerId: string
  const users: Record<string, string> = {}
  let next = 0

  const run = <T = WorkOrder>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`manufacturing.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`manufacturing.${name}.v1`, input, companyId, user)
  const cmd = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const events = <T>(name: string) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare('SELECT payload FROM core_outbox WHERE event_name = ?').all(name) as Array<{ payload: string }>
    file.close()
    return rows.map((r) => JSON.parse(r.payload) as T)
  }

  const product = async (name: string, over: Record<string, unknown> = {}) => {
    const p = await cmd<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', taxGroupId, canBeManufactured: true, ...over })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const receive = async (variantId: string, qty: string, unitCost = '10') => {
    const t = await cmd<{ id: string }>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: TODAY, lines: [{ variantId, qty, unitCost }] })
    await cmd('stock.confirm-transfer.v1', { id: t.id })
    await cmd('stock.validate-transfer.v1', { id: t.id })
  }
  const stock = (variantId: string) => q<{ onHand: string; reserved: string; available: string }>('stock.get-availability.v1', { variantId })
  const line = (variantId: string, qty: string, over: Record<string, unknown> = {}) => ({ variantId, qty, scrapPercent: '0', ...over })
  const draftBom = (variantId: string, lines: unknown[], over: Record<string, unknown> = {}) =>
    run<Bom>('create-bom', { code: `BOM-${++next}`, variantId, revision: '1', kind: 'normal', qty: '1', isDefault: true, lines, ...over })
  const bom = async (variantId: string, lines: unknown[], over: Record<string, unknown> = {}) => {
    const b = await draftBom(variantId, lines, over)
    return run<Bom>('activate-bom', { id: b.id, version: b.version })
  }
  const open = (variantId: string, qtyPlanned: string, over: Record<string, unknown> = {}) => run('create-work-order', { variantId, qtyPlanned, warehouseId, ...over })
  const act = (name: string, wo: Doc, over: Record<string, unknown> = {}, user?: string) => run(name, { id: wo.id, version: wo.version, ...over }, user)
  const production = (wo: Doc, user?: string) => ask<Production>('get-work-order-production', { id: wo.id }, user)
  const settings = async (over: Record<string, unknown>) => run('update-settings', { ...(await ask<Record<string, unknown>>('get-settings')), ...over })
  const center = (over: Record<string, unknown> = {}) => run<Doc>('create-workcenter', { code: `IM-${++next}`, name: `Merkez ${next}`, capacityHours: '8', efficiency: '100', costPerHour: '600', ...over })
  const routing = (lines: unknown[]) => run<Doc>('create-routing', { code: `R-${++next}`, name: 'Rota', active: true, lines })
  const account = async (name: string, permissions: string[]) => {
    const role = await cmd<{ id: string }>('base.create-role.v1', { name: `Rol ${name}`, permissions })
    const user = await cmd<{ id: string }>('base.create-user.v1', { name, email: `${name}@acme.test`, password: PASSWORD })
    await cmd('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] })
    users[name] = user.id
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'stock', 'manufacturing'] })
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
    await account('usta', ['base.company.read', 'product.product.read', 'stock.move.read', 'stock.order.request', 'stock.production.post', 'manufacturing.work-order.read', 'manufacturing.shopfloor.operate'])
    web = new CookieClient(harness.baseUrl)
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 90_000)
  afterAll(async () => {
    await harness?.close()
  })

  it('100 mamul, satırda 2 adet ve %5 fire: ihtiyaç 210 (kabul 1)', async () => {
    const [table, leg] = [await product('Masa'), await product('Ayak')]
    await bom(table, [line(leg, '2', { scrapPercent: '5' })])
    const needs = await ask<{ materials: Array<{ variantId: string; qty: string }> }>('explode-bom', { variantId: table, qty: '100' })
    expect(needs.materials).toMatchObject([{ variantId: leg, qty: '210.000' }])
    const wo = await open(table, '100')
    expect((await production(wo)).materials).toMatchObject([{ required: '210.000' }])
  })

  it('fantom reçete açılır, aynı malzeme toplanır', async () => {
    const [box, kit, screw, wood] = [await product('Kutu'), await product('Vida takımı'), await product('Vida'), await product('Tahta')]
    await bom(kit, [line(screw, '4')], { kind: 'phantom' })
    await bom(box, [line(kit, '2'), line(screw, '1'), line(wood, '1')])
    const wo = await act('release-work-order', await open(box, '10'))
    expect((await production(wo)).materials.map((m) => [m.variantId, m.required])).toEqual([[screw, '90.000'], [wood, '10.000']])
    await expect(open(kit, '1')).rejects.toThrow('Geçersiz girdi')
  })

  it('döngüsel reçete kaydedilmez (kabul 2)', async () => {
    const [a, b, c] = [await product('A'), await product('B'), await product('C')]
    await bom(a, [line(b, '1')])
    await draftBom(b, [line(c, '1')])
    await expect(draftBom(c, [line(a, '1')])).rejects.toThrow(/Reçete döngüsü/)
    await expect(draftBom(c, [line(c, '1')])).rejects.toThrow(/Reçete döngüsü/)
  })

  it('serbest bırakınca malzeme rezerve edilir, iptal rezervasyonu çözer (kabul 3)', async () => {
    const [made, part] = [await product('Sandalye'), await product('Kumaş')]
    await receive(part, '50')
    await bom(made, [line(part, '2')])
    const wo = await act('release-work-order', await open(made, '10'))
    expect(wo.status).toBe('released')
    expect(await stock(part)).toMatchObject({ reserved: '20.000', available: '30.000' })
    expect((await production(wo)).materials).toMatchObject([{ reserved: '20.000', missing: '0.000' }])
    const cancelled = await act('cancel-work-order', wo)
    expect(cancelled.status).toBe('cancelled')
    expect(await stock(part)).toMatchObject({ reserved: '0.000', available: '50.000' })
  })

  it('eksik malzemede iş emri yine serbest kalır, eksik ikmal önerisi olur ve mal gelince rezerve edilir', async () => {
    const [made, part] = [await product('Raf'), await product('Profil', { canBeManufactured: false })]
    await receive(part, '5')
    await bom(made, [line(part, '1')])
    const wo = await act('release-work-order', await open(made, '12'))
    expect((await production(wo)).materials).toMatchObject([{ reserved: '5.000', missing: '7.000' }])
    const suggested = events<{ variantId: string; qty: string; route: string; originRef: string }>('stock.reorder-suggested.v1').filter((e) => e.variantId === part)
    expect(suggested).toMatchObject([{ qty: '7.000', route: 'buy', originRef: wo.number }])
    expect((await ask<{ missing: Array<{ id: string }> }>('get-production-overview')).missing.map((o) => o.id)).toContain(wo.id)
    await receive(part, '10')
    await harness.drainOutbox()
    expect((await production(wo)).materials).toMatchObject([{ reserved: '12.000', missing: '0.000' }])
  })

  it('60 ve 40 bildirilince iş emri kapanır, stok 100 artar, malzeme düşer (kabul 4)', async () => {
    const [made, part] = [await product('Dolap'), await product('Panel')]
    await receive(part, '300')
    await bom(made, [line(part, '2')])
    const released = await act('release-work-order', await open(made, '100'))
    const first = await act('report-production', released, { qty: '60' })
    expect(first).toMatchObject({ status: 'in_progress', qtyProduced: '60.000' })
    expect((await stock(part)).onHand).toBe('180.000')
    await expect(act('report-production', first, { qty: '41' })).rejects.toThrow('Geçersiz girdi')
    await expect(act('cancel-work-order', first)).rejects.toThrow(/iptal edilemez/)
    const done = await act('report-production', first, { qty: '40' })
    expect(done).toMatchObject({ status: 'done', qtyProduced: '100.000' })
    expect((await stock(made)).onHand).toBe('100.000')
    expect(await stock(part)).toMatchObject({ onHand: '100.000', reserved: '0.000' })
    expect(events<{ workOrderId: string }>('manufacturing.work-order-done.v1').filter((e) => e.workOrderId === done.id)).toHaveLength(1)
  })

  it('operasyonlar sırayla yapılır; kalite kontrollü operasyon bitince olay yayımlanır (kabul 5)', async () => {
    const [made, part] = [await product('Kapı'), await product('Menteşe')]
    await receive(part, '100')
    const cut = await center()
    const paint = await center()
    const r = await routing([
      { name: 'Kesim', workcenterId: cut.id, setupMinutes: '10', runMinutes: '1' },
      { name: 'Boya', workcenterId: paint.id, setupMinutes: '0', runMinutes: '2', qualityCheck: true },
    ])
    await bom(made, [line(part, '3', { operationNo: 2 })], { routingId: r.id })
    let order = await act('release-work-order', await open(made, '10'))
    const [first, second] = (await production(order)).operations
    expect([first!.status, second!.status, first!.standardMinutes]).toEqual(['ready', 'pending', '20.00'])
    await expect(act('start-operation', order, { operationId: second!.id })).rejects.toThrow(/Önce "Kesim"/)
    order = await act('start-operation', order, { operationId: first!.id }, users.usta)
    expect(order.status).toBe('in_progress')
    order = await act('pause-operation', order, { operationId: first!.id }, users.usta)
    order = await act('finish-operation', order, { operationId: first!.id }, users.usta)
    expect((await stock(part)).onHand).toBe('100.000')
    order = await act('start-operation', order, { operationId: second!.id }, users.usta)
    order = await act('finish-operation', order, { operationId: second!.id, qtyDone: '10' }, users.usta)
    expect((await stock(part)).onHand).toBe('70.000')
    const done = events<{ operationId: string; qualityCheck: boolean; qtyDone: string }>('manufacturing.operation-done.v1')
    expect(done.find((e) => e.operationId === first!.id)).toMatchObject({ qualityCheck: false })
    expect(done.find((e) => e.operationId === second!.id)).toMatchObject({ qualityCheck: true, qtyDone: '10.000' })
    expect(await act('report-production', order, { qty: '10' }, users.usta)).toMatchObject({ status: 'done' })
  })

  it('iş merkezi arızalanınca olay yayımlanır, bekleyen iş emrinde uyarı görünür (kabul 7)', async () => {
    const [made, part] = [await product('Pencere'), await product('Cam')]
    const c = await center({ downReason: 'Motor arızası' })
    const r = await routing([{ name: 'Montaj', workcenterId: c.id, setupMinutes: '0', runMinutes: '60' }])
    await bom(made, [line(part, '1')], { routingId: r.id })
    const order = await act('release-work-order', await open(made, '16'))
    await run('down-workcenter', { id: c.id, version: c.version })
    expect(events<{ workcenterId: string }>('manufacturing.workcenter-down.v1').map((e) => e.workcenterId)).toContain(c.id)
    expect((await production(order)).operations[0]!.workcenterStopped).toBe(true)
    const notes = await ask<Array<{ text: string }>>('get-work-order-timeline', { id: order.id })
    expect(notes.some((n) => n.text.includes('iş merkezi arızalı'))).toBe(true)
    const load = (await ask<{ load: Array<{ id: string; hours: string; days: string }> }>('get-production-overview')).load
    expect(load.find((w) => w.id === c.id)).toMatchObject({ hours: '16.00', days: '2.0' })
  })

  it('maliyet: standart maliyetle girer, kapanışta gerçekleşene çekilir', async () => {
    await settings({ overheadRate: '10' })
    const [made, part, extra] = [await product('Tezgâh'), await product('Çelik'), await product('Boya kutusu')]
    await receive(part, '100', '10')
    await receive(extra, '10', '5')
    const c = await center({ costPerHour: '600' })
    const r = await routing([{ name: 'Kaynak', workcenterId: c.id, setupMinutes: '0', runMinutes: '6' }])
    await bom(made, [line(part, '2')], { routingId: r.id })
    let order = await act('release-work-order', await open(made, '10'))
    // Malzeme 200 + 60 dk × 600/60 = 600 + genel gider 60 = 860 / 10
    expect((await production(order)).cost).toMatchObject({ standardUnitCost: '86.0000', final: false })
    const line2 = { lines: [{ variantId: extra, qty: '4' }] }
    await expect(act('consume-work-order-materials', order, line2)).rejects.toThrow('Geçersiz girdi')
    order = await act('consume-work-order-materials', order, { ...line2, reason: 'İkinci kat boya' })
    order = await act('report-production', order, { qty: '10' })
    expect(order.status).toBe('done')
    expect((await production(order)).cost).toMatchObject({ materialCost: '220.00', operationCost: '600.00', overheadCost: '60.00', totalCost: '880.00', actualUnitCost: '88.0000', final: true })
    expect(await q('stock.get-material-costs.v1', { warehouseId, variantIds: [made] })).toEqual([{ variantId: made, unitCost: '88.0000' }])
    expect((await production(order, users.usta)).cost).toBeNull()
    await settings({ overheadRate: '0' })
  })

  it('elle tüketimde malzeme bildirimle düşmez, eksik tüketimde iş emri açık kalır', async () => {
    await settings({ consumption: 'manual' })
    const [made, part] = [await product('Sehpa'), await product('Tabla')]
    await receive(part, '20')
    await bom(made, [line(part, '1')])
    let order = await act('release-work-order', await open(made, '5'))
    order = await act('report-production', order, { qty: '5' })
    expect(order.status).toBe('in_progress')
    expect((await stock(part)).onHand).toBe('20.000')
    const [m] = (await production(order)).materials
    order = await act('consume-work-order-materials', order, { lines: [{ materialId: m!.id, qty: '5' }] })
    expect(order.status).toBe('done')
    expect(await stock(part)).toMatchObject({ onHand: '15.000', reserved: '0.000' })
    await settings({ consumption: 'backflush' })
  })

  it('lot takipli mamul iş emrinin lotuyla girer; seri takipli mamul numara ister', async () => {
    const [cream, cocoa, device] = [await product('Krem', { tracking: 'lot' }), await product('Kakao'), await product('Cihaz', { tracking: 'serial' })]
    await receive(cocoa, '50')
    await bom(cream, [line(cocoa, '1')])
    await bom(device, [line(cocoa, '1')])
    const lot = await act('report-production', await act('release-work-order', await open(cream, '5', { lotNo: 'KRM-01' })), { qty: '5' })
    expect((await production(lot)).reports).toMatchObject([{ lotNo: 'KRM-01', qty: '5.000' }])
    const serial = await act('release-work-order', await open(device, '2'))
    await expect(act('report-production', serial, { qty: '2' })).rejects.toThrow('Geçersiz girdi')
    expect(await act('report-production', serial, { qty: '2', serials: ['SN-1', 'SN-2'] })).toMatchObject({ status: 'done' })
  })

  it('siparişe üretim: eksik miktar için iş emri açılır, mamul siparişe rezerve edilir', async () => {
    const [made, part] = [await product('Özel masa'), await product('Özel tabla')]
    await receive(made, '2')
    await receive(part, '50')
    await bom(made, [line(part, '1')])
    const sell = async (qty: string) => {
      const o = await cmd<Doc & { number: string }>('sales.create-order.v1', { customerId, documentDate: TODAY, lines: [{ variantId: made, qty }] })
      const confirmed = await cmd<Doc & { number: string }>('sales.confirm-order.v1', { id: o.id, version: o.version })
      await harness.drainOutbox()
      return confirmed
    }
    const mine = async (no: string) => (await ask<WorkOrder[]>('list-work-orders')).filter((w) => w.sourceNo === no)
    const sale = await sell('6')
    const [order] = await mine(sale.number)
    expect(order).toMatchObject({ status: 'planned', source: 'sales', qtyPlanned: '4.000' })
    await act('report-production', await act('release-work-order', order!), { qty: '4' })
    const [delivery] = await q<Array<{ status: string }>>('stock.list-transfers-by-source.v1', { type: 'sales.order', id: sale.id })
    expect(delivery!.status).toBe('ready')
    expect(await stock(made)).toMatchObject({ onHand: '6.000', available: '0.000' })

    const second = await sell('3')
    expect(await mine(second.number)).toMatchObject([{ status: 'planned', qtyPlanned: '3.000' }])
    await cmd('sales.cancel-order.v1', { id: second.id, version: second.version, reason: 'Vazgeçildi' })
    await harness.drainOutbox()
    expect(await mine(second.number)).toMatchObject([{ status: 'cancelled' }])
  })

  it('ekranlar açılır; atölye işlemleri iş emri ekranından yapılır', async () => {
    const [made, part] = [await product('Ekran mamulü'), await product('Ekran malzemesi')]
    await receive(part, '10')
    const c = await center({ name: 'Ekran merkezi' })
    const r = await routing([{ name: 'Paketleme', workcenterId: c.id, setupMinutes: '0', runMinutes: '1' }])
    const b = await bom(made, [line(part, '1')], { routingId: r.id })
    for (const path of ['workspace', 'settings', 'workcenters', 'workcenters/new', `workcenters/${c.id}`, 'routings', 'routings/new', `routings/${r.id}`, 'boms', 'boms/new', `boms/${b.id}`, 'work-orders', 'work-orders/new', 'work-orders/board', 'work-orders/calendar', 'work-orders/reports/summary']) {
      const page = await web.get(`/manufacturing/${path}`)
      expect(page.status, path).toBe(200)
      expect(page.text, path).not.toContain('@!component')
    }
    let order = await open(made, '5')
    const url = `/manufacturing/work-orders/${order.id}`
    const get = async () => (order = await ask<WorkOrder>('get-work-order', { id: order.id }))
    expect((await web.get(url)).text).toContain('Gerekecek malzemeler')
    expect((await web.post(`${url}/release`, { version: String(order.version) })).status).toBe(303)
    await get()
    const page = (await web.get(url)).text
    expect(page).toContain('Üretim bildir')
    expect(page).toContain('Paketleme')
    const [op] = (await production(order)).operations
    expect((await web.post(`${url}/operation`, { version: String(order.version), operationId: op!.id, action: 'start' })).status).toBe(303)
    await get()
    const refused = await web.post(`${url}/report-output`, { version: String(order.version), qty: '9', scrap: '0' })
    expect(refused.status).toBe(422)
    expect(refused.text).toContain('en çok 5 bildirilebilir')
    expect((await web.post(`${url}/consume`, { version: String(order.version) })).text).toContain('en az bir malzemeye miktar girin')
    expect((await web.post(`${url}/report-output`, { version: String(order.version), qty: '5', scrap: '0', date: TODAY })).status).toBe(303)
    expect(await get()).toMatchObject({ status: 'done' })
    const closed = (await web.get(url)).text
    expect(closed).toContain('Gerçekleşen birim maliyet')
    const worker = new CookieClient(harness.baseUrl)
    await worker.login('usta@acme.test', PASSWORD)
    await worker.get('/')
    const seen = await worker.get(url)
    expect(seen.status).toBe(200)
    expect(seen.text).not.toContain('Gerçekleşen birim maliyet')
  })

  it('OEE: arıza duruşu, standart süre ve fire iş merkezinin etkinliğine yansır', async () => {
    const [made, part] = [await product('Etkinlik mamulü'), await product('Etkinlik malzemesi')]
    await receive(part, '10')
    const c = await center({ name: 'Etkinlik merkezi', workWeek: 'seven', downReason: 'Yağ kaçağı' })
    const r = await routing([{ name: 'Pres', workcenterId: c.id, setupMinutes: '0', runMinutes: '6' }])
    await bom(made, [line(part, '1')], { routingId: r.id })
    const order = await act('release-work-order', await open(made, '10'))
    await act('complete-work-order', await act('report-production', order, { qty: '9', scrap: '1' }))
    const down = await run<Doc>('down-workcenter', { id: c.id, version: c.version })
    const maintained = await run<Doc>('maintain-workcenter', { id: c.id, version: down.version })
    await run('up-workcenter', { id: c.id, version: maintained.version })
    const file = new Database(harness.dbFile)
    const stops = file.prepare('SELECT kind, ended_at FROM manufacturing_workcenter_downtimes WHERE workcenter_id = ? ORDER BY started_at, kind').all(c.id) as Array<{ kind: string; ended_at: string | null }>
    // Arıza günün ilk iki saatinde sürmüş olsun
    const midnight = Date.parse(`${TODAY}T00:00:00+03:00`)
    file.prepare("UPDATE manufacturing_workcenter_downtimes SET started_at = ?, ended_at = ? WHERE workcenter_id = ? AND kind = 'down'").run(new Date(midnight).toISOString(), new Date(midnight + 2 * 3_600_000).toISOString(), c.id)
    file.close()
    expect(stops.map((s) => [s.kind, s.ended_at !== null])).toEqual(expect.arrayContaining([['down', true], ['maintenance', true]]))

    const report = await ask<{ rows: Array<Record<string, unknown>> }>('run-oee', { from: TODAY, to: TODAY, workcenterId: c.id })
    expect(report.rows).toHaveLength(1)
    expect(report.rows[0]).toMatchObject({ operations: 1, breakdownMinutes: '120.00', availability: '75.00', performance: '100.00', quality: '90.00', oee: '67.50', utilization: '12.50', standardMinutes: '60.00', scrap: '1.000' })
    const page = await web.get(`/manufacturing/workcenters/reports/oee?workcenterId=${c.id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Etkinlik merkezi')
    expect(page.text).not.toContain('@!component')
    expect((await web.get('/manufacturing/workcenters/reports/oee/export')).text).toContain('67,50')
    await expect(ask('run-oee', { from: TODAY, to: TODAY }, users.usta)).rejects.toThrow()
  })

  it('izinler: olay komutları kullanıcıya kapalı, atölye izni olmayan bildirim yapamaz', async () => {
    await expect(run('open-sales-work-orders', { orderId: 'x', number: 'x', requested: {} }, users.usta)).rejects.toThrow()
    await account('izleyen', ['product.product.read', 'manufacturing.work-order.read'])
    const made = await product('İzin mamulü')
    await bom(made, [line(await product('İzin malzemesi'), '1')])
    const order = await act('release-work-order', await open(made, '1'))
    await expect(act('report-production', order, { qty: '1' }, users.izleyen)).rejects.toThrow()
    expect((await production(order, users.izleyen)).materials).toHaveLength(1)
  })
})
