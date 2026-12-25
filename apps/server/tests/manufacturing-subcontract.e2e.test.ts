/** manufacturing v1.1: fason üretim (ADR-0020), satın alma kurulu ve kurulu değilken. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CookieClient, startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Doc {
  id: string
  number: string
  version: number
  status: string
}
interface Transfer {
  id: string
  number: string
  type: string
  status: string
  lines: Array<{ id: string; qtyDemand: string }>
}
interface PurchaseOrder extends Doc {
  receiptStatus: string
  lines: Array<{ variantId: string; qtyOrdered: string; qtyReceived: string; unitPrice: string }>
}
interface Production {
  materials: Array<{ id: string; operationNo: number | null; required: string; reserved: string; consumed: string; missing: string; shipping: string; atVendor: string }>
  operations: Array<{ id: string; sequence: number; status: string; qtyDone: string; qtyScrap: string; subcontract: { sent: boolean; serviceOrderNo: string } | null }>
  cost: { materialCost: string; operationCost: string; overheadCost: string; subcontractCost: string; totalCost: string; standardUnitCost: string }
}

async function world(modules: string[]) {
  const harness: HttpHarness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'manufacturing', ...modules] })
  const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
    company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
    admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
  })
  const { companyId } = setup
  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown = {}) => harness.query<T>(name, input, companyId)
  const run = <T = Doc>(name: string, input: unknown) => cmd<T>(`manufacturing.${name}.v1`, input)
  const warehouseId = (await cmd('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
  const taxes = await q<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>('base.list-taxes.v1')
  const vat20 = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator) ?? taxes.find((t) => t.type === 'vat' && t.isActive && t.rate.numerator * 5 === t.rate.denominator)!
  const taxGroupId = (await cmd('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat20.id], purchaseTaxIds: [vat20.id] })).id
  const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1'))[0]!.id
  const supplierId = (await cmd('contacts.create-partner.v1', { kind: 'company', name: 'Boyacı Kaplama A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['supplier'] })).id
  const product = async (name: string, type = 'stockable') => {
    const p = await cmd<Doc & { variants: Array<{ id: string }> }>('product.create-product.v1', { name, type, uomCode: 'C62', taxGroupId, canBeManufactured: type === 'stockable' })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const service = await product('Boya hizmeti', 'service')
  let next = 0
  const center = (over: Record<string, unknown> = {}) => run('create-workcenter', { code: `IM-${++next}`, name: `Merkez ${next}`, capacityHours: '8', efficiency: '100', costPerHour: '60', ...over })
  const receive = async (variantId: string, qty: string) => {
    const t = await cmd('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: TODAY, lines: [{ variantId, qty, unitCost: '10' }] })
    await cmd('stock.confirm-transfer.v1', { id: t.id })
    await cmd('stock.validate-transfer.v1', { id: t.id })
  }
  const [inside, outside] = [await center(), await center({ name: 'Boyahane', supplierId, leadDays: 3, costPerHour: '0' })]
  /** Kesim (içeride, 1 dk) ve boya (fason); mamul başına kesimde 1 sac, boyada 2 gövde */
  const released = async (name: string, qtyPlanned: string, stock = '100') => {
    const [variantId, sheet, body] = [await product(name), await product(`${name} sac`), await product(`${name} gövde`)]
    await receive(sheet, stock)
    await receive(body, stock)
    const routing = await run('create-routing', {
      code: `R-${++next}`,
      name,
      active: true,
      lines: [
        { sequence: 1, name: 'Kesim', workcenterId: inside.id, setupMinutes: '0', runMinutes: '1' },
        { sequence: 2, name: 'Boya', workcenterId: outside.id, setupMinutes: '0', runMinutes: '0', serviceVariantId: service },
      ],
    })
    const bom = await run('create-bom', {
      code: `BOM-${next}`,
      variantId,
      revision: '1',
      kind: 'normal',
      qty: '1',
      isDefault: true,
      routingId: routing.id,
      lines: [
        { variantId: sheet, qty: '1', scrapPercent: '0', operationNo: 1 },
        { variantId: body, qty: '2', scrapPercent: '0', operationNo: 2 },
      ],
    })
    await run('activate-bom', { id: bom.id, version: bom.version })
    const wo = await run('create-work-order', { variantId, qtyPlanned, warehouseId })
    await run('release-work-order', { id: wo.id, version: wo.version })
    await harness.drainOutbox()
    const [cut, paint] = (await production(wo.id)).operations
    return { id: wo.id, number: wo.number, variantId, sheet, body, cut: cut!.id, paint: paint!.id }
  }
  const production = (id: string) => q<Production>('manufacturing.get-work-order-production.v1', { id })
  const order = (id: string) => q<Doc>('manufacturing.get-work-order.v1', { id })
  /** Komutu iş emrinin güncel sürümüyle çalıştırır. */
  const act = async (name: string, id: string, input: Record<string, unknown> = {}) => {
    const after = await run(name, { id, version: (await order(id)).version, ...input })
    await harness.drainOutbox()
    return after
  }
  const cut = async (w: { id: string; cut: string }) => {
    await act('start-operation', w.id, { operationId: w.cut })
    await act('finish-operation', w.id, { operationId: w.cut })
  }
  const shipments = (operationId: string) => q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'manufacturing.subcontract', id: operationId })
  const validate = async (t: Transfer, qty?: string) => {
    await cmd('stock.validate-transfer.v1', { id: t.id, ...(qty ? { lines: [{ lineId: t.lines[0]!.id, qtyDone: qty }] } : {}) })
    await harness.drainOutbox()
  }
  const stock = (variantId: string) => q<{ onHand: string; reserved: string; available: string }>('stock.get-availability.v1', { variantId })
  const painted = async (id: string) => {
    const p = await production(id)
    return { material: p.materials.find((m) => m.operationNo === 2)!, operation: p.operations[1]! }
  }
  return { harness, cmd, q, run, act, cut, released, production, painted, order, shipments, validate, stock, product, center, service, supplierId, warehouseId, inside, outside }
}
type World = Awaited<ReturnType<typeof world>>

describe('Fason üretim · satın alma kurulu', () => {
  let w: World
  const jobs = () => w.q<Array<{ number: string; stage: string; serviceOrderNo: string; dueBack: string | null }>>('manufacturing.list-subcontract-jobs.v1')
  const purchaseOf = async (operationId: string) => {
    const no = (await w.q<{ orders: Array<{ orderNo: string }> }>('stock.get-subcontract-services.v1', { sourceIds: [operationId], rates: [] })).orders[0]!.orderNo
    const found = (await w.q<Doc[]>('purchase.list-orders.v1')).find((o) => o.number === no)!
    return w.q<PurchaseOrder>('purchase.get-order.v1', { id: found.id })
  }

  beforeAll(async () => {
    w = await world(['purchase'])
    await w.cmd('purchase.create-supplier-price.v1', { supplierId: w.supplierId, variantId: w.service, unitPrice: '5', currencyCode: 'TRY' })
  }, 90_000)
  afterAll(async () => {
    await w?.harness.close()
  })

  it('malzeme sevk edilir, iş parça parça dönerken malzeme tüketilir, sipariş kabul görür ve hizmet maliyete girer', async () => {
    const wo = await w.released('Kapı', '10')
    expect((await w.production(wo.id)).cost.standardUnitCost).toBe('36.0000')
    const draft = await purchaseOf(wo.paint)
    expect(draft).toMatchObject({ status: 'draft', lines: [{ variantId: w.service, qtyOrdered: '10', unitPrice: '5.0000' }] })
    expect((await jobs()).find((j) => j.number === wo.number)).toMatchObject({ stage: 'to_send', dueBack: null, serviceOrderNo: draft.number })
    await w.cut(wo)

    await w.act('send-to-subcontractor', wo.id, { operationId: wo.paint })
    const [shipment] = await w.shipments(wo.paint)
    expect(shipment).toMatchObject({ type: 'delivery', status: 'ready' })
    expect((await w.painted(wo.id)).material).toMatchObject({ reserved: '0.000', shipping: '20.000', atVendor: '0.000', missing: '0.000' })
    // Malzeme depodan çıkmadan iş teslim alınamaz.
    await expect(w.act('receive-from-subcontractor', wo.id, { operationId: wo.paint, qtyDone: '4' })).rejects.toThrow(/Fasoncuda yeterli malzeme yok/)
    await w.validate(shipment!)
    expect((await w.painted(wo.id)).material).toMatchObject({ shipping: '0.000', atVendor: '20.000', missing: '0.000' })
    expect(Number((await w.stock(wo.body)).available)).toBe(80)
    expect((await jobs()).find((j) => j.number === wo.number)?.stage).toBe('at_vendor')

    await w.cmd('purchase.confirm-order.v1', { id: draft.id, version: draft.version })
    await w.harness.drainOutbox()
    expect((await purchaseOf(wo.paint)).lines[0]!.qtyReceived).toBe('0')
    await w.act('receive-from-subcontractor', wo.id, { operationId: wo.paint, qtyDone: '4' })
    expect(await w.painted(wo.id)).toMatchObject({ material: { consumed: '8.000', atVendor: '12.000' }, operation: { status: 'in_progress', qtyDone: '4.000' } })
    expect((await purchaseOf(wo.paint)).lines[0]!.qtyReceived).toBe('4')
    // Fasondan dönmeyen miktar üretilmiş sayılmaz.
    await expect(w.act('report-production', wo.id, { qty: '5' })).rejects.toThrow(/Geçersiz girdi/)
    await w.act('report-production', wo.id, { qty: '4' })

    await w.act('receive-from-subcontractor', wo.id, { operationId: wo.paint, qtyDone: '6' })
    expect((await w.painted(wo.id)).operation.status).toBe('done')
    expect((await purchaseOf(wo.paint)).receiptStatus).toBe('full')
    await w.act('report-production', wo.id, { qty: '6' })
    expect((await w.order(wo.id)).status).toBe('done')
    const { cost } = await w.production(wo.id)
    expect(cost).toMatchObject({ materialCost: '300.00', subcontractCost: '50.00' })
    expect(Number((await w.stock(wo.body)).onHand)).toBe(80)
    expect((await jobs()).some((j) => j.number === wo.number)).toBe(false)
  })

  it('son teslimatta eksik kapanır; kalan malzeme geri alınmadan iş emri tamamlanmaz', async () => {
    const wo = await w.released('Pencere', '10')
    await w.cut(wo)
    await w.act('send-to-subcontractor', wo.id, { operationId: wo.paint })
    await w.validate((await w.shipments(wo.paint))[0]!)
    await w.act('receive-from-subcontractor', wo.id, { operationId: wo.paint, qtyDone: '4' })
    await w.act('report-production', wo.id, { qty: '4' })
    await expect(w.act('complete-work-order', wo.id)).rejects.toThrow(/fasondan teslim alınmadı/)
    await w.act('receive-from-subcontractor', wo.id, { operationId: wo.paint, qtyDone: '3', qtyScrap: '1', last: true })
    expect(await w.painted(wo.id)).toMatchObject({ material: { consumed: '16.000', atVendor: '4.000' }, operation: { status: 'done' } })
    await w.act('report-production', wo.id, { qty: '3', scrap: '1' })
    await expect(w.act('complete-work-order', wo.id)).rejects.toThrow(/fasonunda malzeme duruyor/)
    await w.act('take-back-from-subcontractor', wo.id, { operationId: wo.paint })
    expect((await w.painted(wo.id)).material.atVendor).toBe('0.000')
    await w.act('complete-work-order', wo.id)
    expect((await w.stock(wo.body))).toMatchObject({ onHand: expect.stringMatching(/^84/), available: expect.stringMatching(/^84/) })
    expect((await w.production(wo.id)).cost.subcontractCost).toBe('35.00')
  })

  it('kısmi sevkte kalan emirde bekler; sevk iptal edilince malzeme yeniden ayrılır', async () => {
    const wo = await w.released('Raf', '10')
    await w.act('send-to-subcontractor', wo.id, { operationId: wo.paint })
    await w.validate((await w.shipments(wo.paint))[0]!, '6')
    expect((await w.painted(wo.id)).material).toMatchObject({ shipping: '14.000', atVendor: '6.000' })
    await expect(w.act('cancel-work-order', wo.id)).rejects.toThrow(/fasonunda malzeme duruyor/)
    const rest = (await w.shipments(wo.paint)).find((t) => t.status !== 'done')!
    await w.cmd('stock.cancel-transfer.v1', { id: rest.id })
    await w.harness.drainOutbox()
    expect((await w.painted(wo.id)).material).toMatchObject({ shipping: '0.000', atVendor: '6.000', reserved: '14.000', missing: '0.000' })
    // Kalan malzeme yeniden gönderilebilir.
    await w.act('send-to-subcontractor', wo.id, { operationId: wo.paint })
    expect((await w.painted(wo.id)).material).toMatchObject({ shipping: '14.000', reserved: '0.000' })
    await w.act('take-back-from-subcontractor', wo.id, { operationId: wo.paint })
    expect((await w.painted(wo.id)).material).toMatchObject({ shipping: '0.000', atVendor: '0.000', reserved: '20.000' })
  })

  it('serbest iş emri iptal edilince açık sevk emri ve taslak hizmet siparişi de iptal olur', async () => {
    const wo = await w.released('Masa', '5')
    const purchase = await purchaseOf(wo.paint)
    await w.act('cancel-work-order', wo.id)
    expect((await w.q<PurchaseOrder>('purchase.get-order.v1', { id: purchase.id })).status).toBe('cancelled')
    expect(Number((await w.stock(wo.body)).available)).toBe(100)
  })

  it('fason operasyon atölyeden başlatılmaz; hizmet ürünü olmayan rota serbest bırakılmaz', async () => {
    const wo = await w.released('Çekmece', '2')
    await w.cut(wo)
    await expect(w.act('start-operation', wo.id, { operationId: wo.paint })).rejects.toThrow(/fason operasyondur/)
    const [variantId, part] = [await w.product('Kutu'), await w.product('Kutu parçası')]
    const routing = await w.run('create-routing', { code: 'R-EKSIK', name: 'Eksik', active: true, lines: [{ sequence: 1, name: 'Boya', workcenterId: w.outside.id, setupMinutes: '0', runMinutes: '0' }] })
    const bom = await w.run('create-bom', { code: 'BOM-EKSIK', variantId, revision: '1', kind: 'normal', qty: '1', isDefault: true, routingId: routing.id, lines: [{ variantId: part, qty: '1', scrapPercent: '0' }] })
    await w.run('activate-bom', { id: bom.id, version: bom.version })
    const open = await w.run('create-work-order', { variantId, qtyPlanned: '1', warehouseId: w.warehouseId })
    await expect(w.run('release-work-order', { id: open.id, version: open.version })).rejects.toThrow(/Fason hizmeti/)
  })

  it('ihtiyaç planlaması fasondaki malzemeyi yeniden istemez', async () => {
    const wo = await w.released('Tabela', '10', '20')
    await w.cut(wo)
    const suggested = async () => {
      await w.run('run-mrp', {})
      const { rows } = await w.q<{ rows: Array<{ kind: string; qty: string }> }>('manufacturing.page-mrp-suggestions.v1', { status: 'new', grid: { page: 1, perPage: 100, field: 'variantId', term: 'x', ids: [wo.body] } })
      return rows.map((s) => ({ kind: s.kind, qty: Number(s.qty) }))
    }
    await w.act('send-to-subcontractor', wo.id, { operationId: wo.paint })
    expect(await suggested()).toEqual([])
    await w.validate((await w.shipments(wo.paint))[0]!)
    expect(await suggested()).toEqual([])
    // Yeni iş emrinin ihtiyacı fasondaki malzemeyle karşılanmaz.
    await w.run('create-work-order', { variantId: wo.variantId, qtyPlanned: '1', warehouseId: w.warehouseId })
    expect(await suggested()).toEqual([{ kind: 'buy', qty: 2 }])
  })

  it('ekranlar: iş emrindeki fason bölümünden gönderilir, liste açılır, hata açıklamasıyla görünür', async () => {
    const wo = await w.released('Panel', '3')
    await w.cut(wo)
    const web = new CookieClient(w.harness.baseUrl)
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
    const page = (await web.get(`/manufacturing/work-orders/${wo.id}`)).text
    expect(page).toContain('Fasona gönder')
    expect(page).toContain('Boyahane')
    const post = async (body: Record<string, string>) => web.post(`/manufacturing/work-orders/${wo.id}/subcontract`, { version: String((await w.order(wo.id)).version), operationId: wo.paint, ...body })
    expect((await post({ action: 'send' })).status).toBe(303)
    const failed = await post({ action: 'receive', qtyDone: '3' })
    expect(failed.status).toBe(422)
    expect(failed.text).toContain('Fasoncuda yeterli malzeme yok')
    expect((await web.get(`/manufacturing/work-orders/${wo.id}`)).text).toContain('Kalan malzemeyi geri al')
    const list = await web.get('/manufacturing/subcontract-jobs')
    expect(list.status).toBe(200)
    expect(list.text).toContain(wo.number)
  })
})

describe('Fason üretim · satın alma kurulu değil', () => {
  let w: World
  beforeAll(async () => {
    w = await world([])
  }, 90_000)
  afterAll(async () => {
    await w?.harness.close()
  })

  it('malzeme takibi ve teslim alma çalışır; hizmet siparişi ve maliyeti olmaz', async () => {
    const wo = await w.released('Kapak', '2')
    await w.cut(wo)
    await w.act('send-to-subcontractor', wo.id, { operationId: wo.paint })
    await w.validate((await w.shipments(wo.paint))[0]!)
    await w.act('receive-from-subcontractor', wo.id, { operationId: wo.paint, qtyDone: '2' })
    await w.act('report-production', wo.id, { qty: '2' })
    expect((await w.order(wo.id)).status).toBe('done')
    const p = await w.production(wo.id)
    expect(p.operations[1]!.subcontract).toEqual({ sent: true, serviceOrderNo: '' })
    expect(p.cost).toMatchObject({ subcontractCost: '0.00', materialCost: '60.00' })
  })
})
