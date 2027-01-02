/** Nakliye, para (ADR-0077): ek ücretler, depoda bekleme ücreti, toplu fatura, iptal ücreti ve sefer avansları. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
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

describe('Nakliye · para', () => {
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

  const charge = async (id: string, charges: unknown[]) => run('save-order-charges', { id, version: (await getOrder(id)).version, charges })
  const done = async (plate: string, over: Record<string, unknown> = {}, purchase = '10000') => {
    const o = await order(over)
    await plan(o.id, plate, { purchaseAmount: purchase })
    await depart(o.id)
    await deliver(o.id)
    return getOrder(o.id)
  }
  const invoice = (id: string) => q<{ totals: { subtotal: string }; lines: Array<{ description: string; unitPrice: string }> }>('finance.get-invoice.v1', { id })

  it('bekleme ve hamaliye hem müşteriye hem nakliyeciye yazılır; kâr ve iki fatura bunları içerir', async () => {
    const o = await done('41 DP 200')
    const page = await web.post(`/logistics/orders/${o.id}/charges`, { version: String(o.version), chargeCount: '3', c0_kind: 'waiting', c0_description: '4 saat', c0_amount: '1500', c1_kind: 'handling', c1_description: '', c1_amount: '0' })
    expect(page.status).toBe(422)
    expect(page.text).toContain('value="4 saat"')
    await charge(o.id, [{ kind: 'waiting', description: '4 saat', amount: '1500' }, { kind: 'handling', amount: '500' }])
    expect(await getOrder(o.id)).toMatchObject({ chargesTotal: '2000.00', profit: '12000.00' })
    const trip = await q<Trip & Record<string, unknown>>('logistics.get-trip.v1', { id: o.tripId })
    const edit = (paidBy: string) => run('update-trip', { id: trip.id, version: trip.version, source: 'carrier', carrierId, purchaseAmount: '10000', carrierVehicleId: trip.carrierVehicleId, departsOn: trip.departsOn, managerId: admin, lines: [{ kind: 'waiting', amount: '800', paidBy }] })
    await expect(edit('driver')).rejects.toThrow()
    await edit('carrier')
    expect(await getOrder(o.id)).toMatchObject({ cost: '10800.00', profit: '11200.00' })
    const { billId } = await run<{ billId: string }>('create-trip-bill', { id: trip.id, version: (await getTrip(trip.id)).version })
    const bill = await q<{ totals: { subtotal: string }; lines: unknown[]; version: number }>('finance.get-vendor-bill.v1', { id: billId })
    expect([Number(bill.totals.subtotal), bill.lines.length]).toEqual([10800, 2])

    await run('invoice-order', { id: o.id, version: (await getOrder(o.id)).version })
    const sale = await invoice((await getOrder(o.id) as never as { invoiceId: string }).invoiceId)
    expect(Number(sale.totals.subtotal)).toBe(22000)
    expect(sale.lines.map((l) => l.description)).toEqual([expect.stringContaining('Gebze'), expect.stringContaining('Bekleme ücreti: 4 saat'), expect.stringContaining('Hamaliye')])
    await expect(charge(o.id, [])).rejects.toThrow('Faturası açılan')
  })

  it('aynı müşterinin işleri tek faturada toplanır; fatura silinince hepsi yeniden bekler', async () => {
    const a = await done('41 DP 210')
    const b = await done('41 DP 211', { saleAmount: '30000', customerRef: 'PO-77' })
    await charge(b.id, [{ kind: 'extra_stop', amount: '750.5' }])
    const second = (await cmd<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Beta GmbH', countryCode: 'DE', foreignTaxId: 'DE100000009', roles: ['customer'] })).id
    const other = await done('41 DP 212', { customerId: second })
    await expect(run('invoice-orders', { ids: [a.id, other.id] })).rejects.toThrow('aynı müşterinin')
    expect((await web.get('/logistics/orders/invoicing')).text).toContain(a.number)
    const sent = await web.post('/logistics/orders/invoicing', { ids: [a.id, b.id] })
    const invoiceId = sent.headers.get('location')!.split('/').pop()!
    const draft = await invoice(invoiceId)
    expect([Number(draft.totals.subtotal), draft.lines.length]).toEqual([50750.5, 3])
    for (const x of [a, b]) expect(await getOrder(x.id)).toMatchObject({ status: 'invoiced', invoiceId })
    await expect(run('invoice-orders', { ids: [a.id] })).rejects.toThrow('faturalanacak durumda değil')
    await cmd('finance.delete-invoice.v1', { id: invoiceId })
    await vi.waitFor(async () => { for (const x of [a, b]) expect(await getOrder(x.id)).toMatchObject({ status: 'delivered', invoiceId: null }) }, 10_000)
  })

  it('iptal edilen işin yalnızca iptal ücreti faturalanır', async () => {
    const o = await order()
    await run('cancel-order', { id: o.id, version: o.version, cancelReason: 'Müşteri vazgeçti' })
    await expect(run('invoice-orders', { ids: [o.id] })).rejects.toThrow('faturalanacak durumda değil')
    await charge(o.id, [{ kind: 'cancellation', amount: '3000' }])
    expect((await web.get(`/logistics/orders/${o.id}`)).text).toContain('Ek ücreti faturala')
    const { invoiceId } = await run<{ invoiceId: string }>('invoice-orders', { ids: [o.id] })
    expect(Number((await invoice(invoiceId)).totals.subtotal)).toBe(3000)
    expect(await getOrder(o.id)).toMatchObject({ status: 'cancelled', invoiceId, profit: '3000.00' })
  })

  it('depoda geçen gün palet fiyatından ücretlenir; ücretsiz gün düşer', async () => {
    const job = await order({ loadOn: day(-6), pallets: 10 })
    await split(job.id, { mode: 'transfer', place: 'İzmit depomuz', on: day(-6), departOn: day(), warehouseId, goods: [{ variantId, qty: '10' }] })
    const store = async () => run('charge-storage', { id: job.id, version: (await getOrder(job.id)).version })
    await expect(store()).rejects.toThrow('ayarlarında')
    const settings = await q<Record<string, unknown>>('logistics.get-settings.v1', {})
    await run('update-settings', { ...settings, storagePrice: '20', storageFreeDays: 2 })
    await expect(store()).rejects.toThrow('henüz depomuza girmemiş')
    const [collect, ship] = await legs(job.id)
    await plan(collect!.id, '41 DP 220')
    await depart(collect!.id)
    await deliver(collect!.id, { deliveredOn: day(-5) })
    await plan(ship!.id, '41 DP 221', { purchaseAmount: '9000' })
    await depart(ship!.id)
    // 5 gün depoda, 2 gün ücretsiz: 3 gün x 10 palet x 20 TL
    await store()
    expect(await store()).toMatchObject({ charges: [{ kind: 'storage', amount: '600.00' }], profit: '11600.00' })
  })

  it('nakliyeciye avans finansta ödeme taslağı, şoföre ödeme talebi açar; kalan hesaplanır', async () => {
    const o = await order()
    const planned = await plan(o.id, '41 DP 230', { purchaseAmount: '12000' })
    const cashbox = await cmd<{ id: string }>('finance.create-cashbox.v1', { code: 'KS1', name: 'Merkez kasa', currencyCode: 'TRY' })
    const tripId = planned.tripId!
    await expect(run('give-trip-advance', { id: tripId, amount: '4000' })).rejects.toThrow()
    const sent = await web.post(`/logistics/trips/${tripId}/advance`, { amount: '4000', accountId: `cashbox:${cashbox.id}`, date: day(), note: 'Yakıt için' })
    expect(sent.status).toBe(303)
    const view = await q<{ rows: Array<{ id: string; paymentId: string; state: string }>; balance: string }>('logistics.get-trip-advances.v1', { id: tripId })
    expect(view).toMatchObject({ rows: [{ state: 'open' }] })
    expect(Number(view.balance)).toBe(-8000)
    const payment = await q<{ version: number; isAdvance: boolean }>('finance.get-payment.v1', { id: view.rows[0]!.paymentId })
    expect(payment.isAdvance).toBe(true)
    await expect(run('cancel-trip', { id: tripId, version: (await getTrip(tripId)).version, cancelReason: 'x' })).rejects.toThrow('avans')
    await run('withdraw-trip-advance', { id: tripId, advanceId: view.rows[0]!.id })
    await expect(q('finance.get-payment.v1', { id: view.rows[0]!.paymentId })).rejects.toThrow()

    const modelId = (await cmd<{ id: string }>('fleet.create-vehicle-model.v1', { brand: 'Ford', name: 'Trucks', body: 'truck', active: true })).id
    const v = await cmd<{ id: string; version: number; status: string }>('fleet.create-vehicle.v1', { plate: '34 NAK 900', modelId, fuelType: 'diesel', usage: 'commercial', ownership: 'owned', managerId: admin })
    if (v.status !== 'active') await cmd('fleet.activate-vehicle.v1', { id: v.id, version: v.version })
    const vehicleId = v.id
    const driverId = (await cmd<{ id: string }>('fleet.create-driver.v1', { name: 'Veli Doğan', active: true })).id
    const own = await order()
    const trip = await getTrip((await run('plan-order', { id: own.id, version: own.version, mode: 'own', vehicleId, driverId })).tripId!)
    await run('give-trip-advance', { id: trip.id, amount: '5000' })
    await run('update-trip', { id: trip.id, version: (await getTrip(trip.id)).version, source: 'own', vehicleId, driverId, departsOn: day(), managerId: admin, lines: [{ kind: 'fuel', amount: '3200', paidBy: 'driver' }, { kind: 'toll', amount: '400' }] })
    const after = await q<{ rows: Array<{ id: string; state: string }>; balance: string }>('logistics.get-trip-advances.v1', { id: trip.id })
    expect([after.rows[0]!.state, Number(after.balance)]).toEqual(['open', 1800])
    const open = await q<Array<{ sourceId: string; payeeName: string }>>('finance.list-payment-requests.v1', { status: 'open' })
    expect(open.find((x) => x.sourceId === after.rows[0]!.id)?.payeeName).toBe('Veli Doğan')
    expect((await web.get(`/logistics/trips/${trip.id}`)).text).toContain('Şoförün iade edeceği')
    await run('withdraw-trip-advance', { id: trip.id, advanceId: after.rows[0]!.id })
    expect(await q('finance.list-payment-requests.v1', { status: 'open' })).toEqual([])
  })
})
