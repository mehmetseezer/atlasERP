/** Nakliye ayakları (ADR-0076): depoya çekip sevk, yolda aktarma, iki araca bölme, dönüş, nokta nokta teslim ve yoldaki araca yük. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Order {
  id: string
  version: number
  number: string
  status: string
  tripId: string | null
  depotTransferId: string | null
  parentId: string | null
  saleAmount: string | null
  cost: string | null
  profit: string | null
}
interface Trip {
  id: string
  version: number
  token: string
  status: string
}

describe('Nakliye · ayaklar', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  let customer: string
  let warehouseId: string
  let variantId: string
  let carrierId: string

  const cmd = <T>(name: string, input: unknown, user?: string) => harness.dispatch<T>(name, input, companyId, user)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const run = <T = Order>(name: string, input: unknown) => cmd<T>(`logistics.${name}.v1`, input)
  const order = (over: Record<string, unknown> = {}) =>
    run('create-order', { customerId: customer, ownerId: admin, saleAmount: '20000', loadPlace: 'Gebze', loadOn: day(), unloadPlace: 'İzmir', unloadOn: day(2), loadType: 'full', cargo: 'Koli', ...over })
  const getOrder = (id: string) => q<Order>('logistics.get-order.v1', { id })
  const getTrip = (id: string) => q<Trip>('logistics.get-trip.v1', { id })
  const legs = (id: string) => q<Order[]>('logistics.list-order-legs.v1', { id })
  const plan = async (id: string, plate: string, more: Record<string, unknown> = {}) => run('plan-order', { id, version: (await getOrder(id)).version, mode: 'carrier', carrierId, plate, ...more })
  const split = async (id: string, more: Record<string, unknown>) => run('split-order', { id, version: (await getOrder(id)).version, ...more })
  const depart = async (id: string) => run<Trip>('depart-trip', { id: (await getOrder(id)).tripId, version: (await getTrip((await getOrder(id)).tripId!)).version })
  const stop = async (id: string, index: number, more: Record<string, unknown> = {}) => run('deliver-stop', { id, version: (await getOrder(id)).version, index, result: 'ok', ...more })
  const deliver = async (id: string, more: Record<string, unknown> = {}) => run('deliver-order', { id, version: (await getOrder(id)).version, deliveredOn: day(), deliveredTo: 'Ali Kaya', ...more })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'finance', 'fleet', 'logistics'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Lojistik A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    admin = (await q<Array<{ id: string; email: string }>>('base.list-users.v1', {})).find((u) => u.email === ADMIN.email)!.id
    const partner = async (name: string, role: string, tax: string) => (await cmd<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'DE', foreignTaxId: tax, roles: [role] })).id
    customer = await partner('Delta Gıda GmbH', 'customer', 'DE100000001')
    carrierId = (await run('create-carrier', { partnerId: await partner('Yılmaz Nakliyat', 'supplier', 'DE100000002'), name: 'Yılmaz Nakliyat', kind: 'company', licence: 'K1', active: true })).id
    warehouseId = (await cmd<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    const taxGroupId = (await cmd<{ id: string }>('product.create-tax-group.v1', { code: 'KDV0', name: 'Vergisiz', saleTaxIds: [], purchaseTaxIds: [] })).id
    const p = await cmd<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name: 'Kuru gıda kolisi', type: 'stockable', uomCode: 'C62', taxGroupId })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
  }, 120_000)
  afterAll(() => harness?.close())

  it('depoya çekilen yük ertesi gün piyasa aracıyla üç noktaya gider: tek iş, tek net kâr, tek fatura', async () => {
    const stops = [{ kind: 'unload', place: 'Bursa Kent Gıda' }, { kind: 'unload', place: 'Aydın' }]
    const job = await order({ saleAmount: '35000', loadOn: day(-1), loadPlace: 'İspak Ambalaj', unloadPlace: 'İzmir Tobacco', stops, weightKg: '13000', cargo: 'Paletli ambalaj', body: 'truck', box: 'closed' })
    const form = { version: String(job.version), mode: 'transfer', place: 'İzmit depomuz', on: day(-1), departOn: day(), warehouseId, goodsCount: '2', g0_variantId: variantId, g0_qty: '26' }
    expect((await web.get(`/logistics/orders/${job.id}/split`)).text).toContain('data-split="share"')
    const bad = await web.post(`/logistics/orders/${job.id}/split`, { ...form, place: '' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('value="26"')
    expect(await legs(job.id)).toEqual([])
    const done = await web.post(`/logistics/orders/${job.id}/split`, form)
    expect(done.headers.get('location')).toContain(`/logistics/orders/${job.id}?saved`)

    const [collect, ship] = await legs(job.id)
    expect(collect).toMatchObject({ number: `${job.number}/1`, legKind: 'collect', unloadPlace: 'İzmit depomuz', saleAmount: null, stops: [], box: 'closed' })
    expect(ship).toMatchObject({ number: `${job.number}/2`, legKind: 'main', loadPlace: 'İzmit depomuz', loadOn: day(), saleAmount: '35000.00', unloadPlace: 'İzmir Tobacco' })
    await expect(plan(job.id, '41 DP 100')).rejects.toThrow()
    await expect(run('cancel-order', { id: collect!.id, version: collect!.version, cancelReason: 'x' })).rejects.toThrow()

    const first = await plan(collect!.id, '41 DP 100', { purchaseAmount: '1500' })
    await cmd('stock.validate-transfer.v1', { id: first.depotTransferId })
    await depart(first.id)
    await deliver(first.id)
    expect(await getOrder(job.id)).toMatchObject({ status: 'in_transit', cost: '1500.00' })

    const second = await plan(ship!.id, '41 DP 101', { purchaseAmount: '30000' })
    await cmd('stock.validate-transfer.v1', { id: second.depotTransferId })
    expect(await getOrder(job.id)).toMatchObject({ cost: '31500.00', profit: '3500.00' })
    await depart(second.id)
    await stop(second.id, 0, { deliveredTo: 'Ayşe Er' })
    await expect(stop(second.id, 0)).rejects.toThrow('zaten tamamlanmış')
    await expect(stop(second.id, 1, { result: 'short' })).rejects.toThrow()
    await stop(second.id, 1, { result: 'short', note: '1 palet eksik' })
    expect((await web.get('/logistics/workspace')).text).toContain('Sorunlu teslimler')
    await deliver(second.id)
    const page = (await web.get(`/logistics/orders/${job.id}`)).text
    for (const text of ['data-testid="order-legs"', `${job.number}/2`]) expect(page).toContain(text)
    expect((await web.get(`/logistics/orders/${ship!.id}`)).text).toContain('1 palet eksik')

    const whole = await getOrder(job.id)
    expect(whole.status).toBe('delivered')
    const leg = await getOrder(ship!.id)
    await expect(run('invoice-order', { id: leg.id, version: leg.version })).rejects.toThrow()
    await run('invoice-order', { id: whole.id, version: whole.version })
    expect((await getOrder(job.id)).status).toBe('invoiced')
    // Listede ve müşteri dökümünde iş bir kez görünür.
    const list = (await web.get('/logistics/orders')).text
    expect(list).toContain(job.number)
    expect(list).not.toContain(`${job.number}/2`)
    for (const url of ['/logistics/orders/board', '/logistics/orders/calendar']) expect((await web.get(url)).status).toBe(200)
  })

  it('araç yolda bozulunca kalan duraklar yeni araca geçer, iki aracın maliyeti işte toplanır', async () => {
    const job = await order({ stops: [{ kind: 'unload', place: 'Bursa' }, { kind: 'unload', place: 'Manisa' }], weightKg: '9000' })
    await plan(job.id, '41 DP 110', { purchaseAmount: '8000' })
    await depart(job.id)
    await stop(job.id, 0)
    await split(job.id, { mode: 'transfer', place: 'Susurluk', on: day() })
    const [broken, fresh] = await legs(job.id)
    expect([broken!.status, fresh!.status]).toEqual(['in_transit', 'requested'])
    expect((broken as never as { stops: unknown[] }).stops).toHaveLength(1)
    expect(fresh).toMatchObject({ loadPlace: 'Susurluk', stops: [{ place: 'Manisa' }] })
    await plan(fresh!.id, '41 DP 111', { purchaseAmount: '5000' })
    expect(await getOrder(job.id)).toMatchObject({ status: 'in_transit', cost: '13000.00', profit: '7000.00' })
    await deliver(broken!.id)
    await depart(fresh!.id)
    await stop(fresh!.id, 0)
    await deliver(fresh!.id)
    expect((await getOrder(job.id)).status).toBe('delivered')
  })

  it('büyük yük iki araca bölünür, satış ağırlığa göre dağılır; araç verilmeden geri birleştirilir', async () => {
    const job = await order({ weightKg: '40000', saleAmount: '40000' })
    await expect(split(job.id, { mode: 'share', weightKg: '40000' })).rejects.toThrow()
    await split(job.id, { mode: 'share', weightKg: '10000' })
    expect((await legs(job.id)).map((l) => l.saleAmount)).toEqual(['30000.00', '10000.00'])
    const parent = await getOrder(job.id)
    await run('merge-order', { id: job.id, version: parent.version })
    expect(await legs(job.id)).toEqual([])
    await split(job.id, { mode: 'share', weightKg: '15000' })
    const [a] = await legs(job.id)
    await split(a!.id, { mode: 'share', weightKg: '5000' })
    expect((await legs(job.id)).map((l) => l.saleAmount)).toEqual(['20000.00', '5000.00', '15000.00'])
    await plan(a!.id, '41 DP 120')
    await expect(run('merge-order', { id: job.id, version: (await getOrder(job.id)).version })).rejects.toThrow('Araç verilmiş ayak')
  })

  it('kabul edilmeyen yük depoya döner; dönüşün maliyeti kârdan düşer', async () => {
    const job = await order({ weightKg: '5000' })
    await plan(job.id, '41 DP 130', { purchaseAmount: '12000' })
    await depart(job.id)
    await deliver(job.id, { deliveryResult: 'rejected', deliveryNote: 'Ambalaj yırtık' })
    await split(job.id, { mode: 'return', place: 'İzmit depomuz', on: day(), warehouseId, goods: [{ variantId, qty: '5' }] })
    const [, back] = await legs(job.id)
    expect(back).toMatchObject({ legKind: 'return', loadPlace: 'İzmir', saleAmount: null })
    const planned = await plan(back!.id, '41 DP 131', { purchaseAmount: '3000' })
    expect(planned.depotTransferId).not.toBeNull()
    expect(await getOrder(job.id)).toMatchObject({ status: 'in_transit', cost: '15000.00', profit: '5000.00' })
  })

  it('yoldaki araca dönüş yükü eklenir; şoför bağlantıdan yükü alır ve durakları bildirir', async () => {
    const going = await order()
    await plan(going.id, '41 DP 140', { purchaseAmount: '10000' })
    await depart(going.id)
    const extra = await order({ loadPlace: 'İzmir', unloadPlace: 'Gebze', stops: [{ kind: 'unload', place: 'Balıkesir' }] })
    const tripId = (await getOrder(going.id)).tripId!
    await run('plan-order', { id: extra.id, version: extra.version, mode: 'trip', tripId })
    expect((await getOrder(extra.id)).status).toBe('planned')
    const url = `/logistics/driver/${(await getTrip(tripId)).token}`
    const driver = harness.client()
    expect((await driver.get(url)).text).toContain('Bu yükü aldım')
    const tell = (form: Record<string, string>) => driver.request('POST', url, { form: { orderId: extra.id, ...form } })
    expect((await tell({ action: 'load' })).text).toContain('Yükü aldığınız bildirildi')
    expect((await getOrder(extra.id)).status).toBe('in_transit')
    expect((await driver.get(url)).text).toContain('Son teslim noktası: Gebze')
    const missing = await tell({ action: 'stop', stop: '0', result: 'damaged', deliveredTo: 'Veli' })
    expect(missing.status).toBe(422)
    expect(missing.text).toContain('value="Veli"')
    expect((await tell({ action: 'stop', stop: '0', result: 'damaged', note: '2 koli ezik', deliveredTo: 'Veli' })).text).toContain('Tamamlanan duraklar: Balıkesir')
    expect(await getOrder(extra.id)).toMatchObject({ stops: [{ result: 'damaged', note: '2 koli ezik', deliveredTo: 'Veli' }] })
    await tell({ action: 'deliver', deliveredTo: 'Can Su', result: 'ok' })
    expect((await getTrip(tripId)).status).toBe('on_road')
    await deliver(going.id)
    expect((await getTrip(tripId)).status).not.toBe('on_road')
  })
})
