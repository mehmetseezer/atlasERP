/** logistics + stock (ADR-0074): yük kendi depomuza girince ya da çıkınca stokta mal kabul ya da sevk emri açılır ve işi izler. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Order {
  id: string
  version: number
  status: string
  tripId: string | null
  depot: string | null
  depotTransferId: string | null
  depotTransferNo: string
}
interface Trip {
  id: string
  version: number
  token: string
}
interface Transfer {
  id: string
  type: string
  status: string
  ownerId: string | null
  vehiclePlate: string
  driverName: string
  scheduledDate: string
  deliveryAddress: string
  lines: Array<{ id: string; qtyDemand: string }>
}

describe('Nakliye · kendi depomuz', () => {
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
  const run = <T = Order>(name: string, input: unknown, user?: string) => cmd<T>(`logistics.${name}.v1`, input, user)
  const input = (over: Record<string, unknown> = {}) => ({
    customerId: customer, ownerId: admin, saleAmount: '20000', loadPlace: 'Gebze, Kocaeli', loadOn: day(), unloadPlace: 'Kemalpaşa, İzmir', unloadOn: day(1), loadType: 'full', cargo: 'Koli',
    depot: 'in', warehouseId, goods: [{ variantId, qty: '10' }], ...over,
  })
  const order = (over: Record<string, unknown> = {}) => run('create-order', input(over))
  const getOrder = (id: string) => q<Order>('logistics.get-order.v1', { id })
  const getTrip = (id: string) => q<Trip>('logistics.get-trip.v1', { id })
  const plan = async (o: Order, plate: string) => run('plan-order', { id: o.id, version: o.version, mode: 'carrier', carrierId, plate })
  const step = (name: string, d: { id: string; version: number }, more: Record<string, unknown> = {}) => run(name, { id: d.id, version: d.version, ...more })
  const transfers = (o: Order) => q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'logistics.order', id: o.id })
  const transfer = (id: string) => q<Transfer>('stock.get-transfer.v1', { id })
  const inStock = async (owner: string) =>
    (await q<Array<{ qty: string }>>('stock.list-quants.v1', { variantId, warehouseId, owner })).reduce((sum, r) => sum + Number(r.qty), 0)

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

  it('müşterinin malı girer ve çıkar: emir araçla açılır, plaka ve şoförü izler, stok değerine girmez', async () => {
    const waiting = await order()
    expect(await transfers(waiting)).toEqual([])
    const o = await plan(waiting, '41 DP 001')
    expect(o.depotTransferNo).not.toBe('')
    expect(await transfer(o.depotTransferId!)).toMatchObject({ type: 'receipt', status: 'ready', ownerId: customer, vehiclePlate: '41DP001', scheduledDate: day(1) })
    // Nakliyeci bağlantıdan başka araç bildirirse depo yeni plakayı ve şoförü görür.
    const trip = await getTrip(o.tripId!)
    const told = await harness.client().request('POST', `/logistics/driver/${trip.token}`, { form: { action: 'details', plate: '41 DP 002', driverName: 'Selim Arı' } })
    expect(told.status).toBe(200)
    expect(await transfer(o.depotTransferId!)).toMatchObject({ vehiclePlate: '41DP002', driverName: 'Selim Arı' })

    await cmd('stock.validate-transfer.v1', { id: o.depotTransferId })
    expect([await inStock(customer), await inStock('own')]).toEqual([10, 0])
    expect((await q<{ totalValue: string }>('stock.report-inventory.v1', {})).totalValue).toMatch(/^0/)
    // Depo malı aldıktan sonra iş araçtan çıkarılamaz, malları değişmez; öbür bilgileri değişir.
    await expect(step('release-order', await getOrder(o.id))).rejects.toThrow('depoda işlendi')
    await expect(run('update-order', { ...input({ goods: [{ variantId, qty: '12' }] }), id: o.id, version: (await getOrder(o.id)).version })).rejects.toThrow('depoda işlendi')
    await run('update-order', { ...input({ notes: 'Rampa 2' }), id: o.id, version: (await getOrder(o.id)).version })
    expect(await transfers(o)).toHaveLength(1)

    const out = await plan(await order({ depot: 'out', goods: [{ variantId, qty: '4' }], unloadAddress: 'Sanayi Cad. 3' }), '41 DP 003')
    const leaving = await transfer(out.depotTransferId!)
    expect(leaving).toMatchObject({ type: 'delivery', status: 'ready', ownerId: customer, scheduledDate: day() })
    expect(leaving.deliveryAddress).toContain('Sanayi Cad. 3')
    await cmd('stock.validate-transfer.v1', { id: leaving.id })
    expect(await inStock(customer)).toBe(6)
  })

  it('iş değişince emir yenilenir; araçtan çıkınca ve sefer iptal olunca emir de iptal olur', async () => {
    let o = await plan(await order(), '41 DP 010')
    const first = o.depotTransferId!
    o = await run('update-order', { ...input({ unloadOn: day(3) }), id: o.id, version: o.version })
    expect(o.depotTransferId).toBe(first)
    expect((await transfer(first)).scheduledDate).toBe(day(3))
    o = await run('update-order', { ...input({ goods: [{ variantId, qty: '25' }] }), id: o.id, version: o.version })
    expect(o.depotTransferId).not.toBe(first)
    expect((await transfer(first)).status).toBe('cancelled')
    expect((await transfer(o.depotTransferId!)).lines[0]!.qtyDemand).toBe('25.000')
    const second = o.depotTransferId!
    o = await step('release-order', o)
    expect(o).toMatchObject({ depotTransferId: null, depotTransferNo: '' })
    expect((await transfer(second)).status).toBe('cancelled')
    // Yeniden araç verilince yeni emir açılır; sefer iptal edilince o da kapanır.
    o = await plan(o, '41 DP 010')
    const third = o.depotTransferId!
    await step('cancel-trip', await getTrip(o.tripId!), { cancelReason: 'Araç gelmedi' })
    expect((await transfer(third)).status).toBe('cancelled')
    expect(await getOrder(o.id)).toMatchObject({ status: 'requested', depotTransferId: null })
    // Depo seçimi kaldırılınca da emir kalmaz.
    o = await plan(await getOrder(o.id), '41 DP 010')
    o = await run('update-order', { ...input({ depot: undefined, warehouseId: undefined, goods: undefined }), id: o.id, version: o.version })
    expect(o).toMatchObject({ depot: null, depotTransferId: null })
    expect((await transfers(o)).every((t) => t.status === 'cancelled')).toBe(true)
  })

  it('kendi malımız sahipsiz girer; kabul edilen teklif de emir açar', async () => {
    const o = await order({ goodsOwner: 'own', goods: [{ variantId, qty: '3' }] })
    const offer = await run<{ id: string; version: number }>('create-offer', { orderId: o.id, carrierId, amount: '9000', plate: '41 DP 020' })
    await step('accept-offer', offer)
    const planned = await getOrder(o.id)
    expect(await transfer(planned.depotTransferId!)).toMatchObject({ ownerId: null, vehiclePlate: '41DP020' })
    await cmd('stock.validate-transfer.v1', { id: planned.depotTransferId })
    expect(await inStock('own')).toBe(3)
  })

  it('bugün depoya çekilen mal ertesi gün piyasa aracıyla üç noktaya çıkar (iki iş)', async () => {
    const was = await inStock(customer)
    const coming = await plan(await order({ saleAmount: undefined, unloadPlace: 'İzmit, Kocaeli', unloadOn: day(), cargo: 'Paletli ambalaj', weightKg: '13000', goods: [{ variantId, qty: '26' }] }), '41 DP 050')
    await cmd('stock.validate-transfer.v1', { id: coming.depotTransferId })
    await step('depart-trip', await getTrip(coming.tripId!))
    await step('deliver-order', await getOrder(coming.id), { deliveredOn: day(), deliveredTo: 'Depo' })
    expect(await inStock(customer)).toBe(was + 26)

    const stops = [{ kind: 'unload', place: 'Bursa' }, { kind: 'unload', place: 'Aydın' }]
    const waiting = await order({ depot: 'out', saleAmount: '35000', loadPlace: 'İzmit, Kocaeli', loadOn: day(1), unloadPlace: 'İzmir', unloadOn: day(2), stops, weightKg: '13000', goods: [{ variantId, qty: '26' }] })
    const leaving = await run<Order & { profit: string }>('plan-order', { id: waiting.id, version: waiting.version, mode: 'carrier', carrierId, plate: '41 DP 051', purchaseAmount: '30000' })
    expect(leaving.profit).toBe('5000.00')
    expect(await transfer(leaving.depotTransferId!)).toMatchObject({ type: 'delivery', status: 'ready', ownerId: customer, scheduledDate: day(1), vehiclePlate: '41DP051' })
    await cmd('stock.validate-transfer.v1', { id: leaving.depotTransferId })
    await step('depart-trip', await getTrip(leaving.tripId!))
    expect((await getOrder(leaving.id)).status).toBe('in_transit')
    expect(await inStock(customer)).toBe(was)
  })

  it('depo ve mal olmadan yön seçilmez; formdan girilir ve depo kaydı işte görünür', async () => {
    await expect(order({ warehouseId: undefined })).rejects.toThrow()
    await expect(order({ goods: [] })).rejects.toThrow()
    await expect(order({ goods: [{ variantId, qty: '0' }] })).rejects.toThrow()
    const form = { customerId: customer, ownerId: admin, loadPlace: 'Gebze, Kocaeli', loadOn: day(), unloadPlace: 'Depomuz', loadType: 'full', cargo: 'Koli' }
    const depot = { depotForm: '1', depot: 'in', warehouseId, goodsOwner: 'customer', goodsCount: '3', g0_variantId: variantId, g0_qty: '7,5' }
    const bad = await web.post('/logistics/orders', { ...form, ...depot, g0_qty: 'çok' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('value="çok"')
    const saved = await web.post('/logistics/orders', { ...form, ...depot })
    expect(saved.status).toBe(303)
    const id = /orders\/([^?]+)/.exec(saved.headers.get('location')!)![1]!
    const o = await plan(await getOrder(id), '41 DP 030')
    const text = (await web.get(`/logistics/orders/${id}`)).text
    expect(text).toContain(`/stock/transfers/${o.depotTransferId}`)
    expect(text).toContain(o.depotTransferNo)
    expect(text).toContain('Depoda bekleniyor')
    // Depo bölümü formda yokken kaydetmek bilgiyi silmez.
    expect((await web.post(`/logistics/orders/${id}`, { ...form, version: String((await getOrder(id)).version) })).status).toBe(303)
    expect(await getOrder(id)).toMatchObject({ depot: 'in', depotTransferId: o.depotTransferId })
  })

  it('stok emri isteme izni olmayan kullanıcı depolu işe araç veremez; iş değişmeden kalır', async () => {
    const role = await cmd<{ id: string }>('base.create-role.v1', { name: 'Planlama', permissions: ['logistics.order.read', 'logistics.order.plan', 'logistics.trip.create', 'contacts.partner.read', 'base.user.read'] })
    const user = (await cmd<{ id: string }>('base.create-user.v1', { name: 'Planlama', email: 'plan@acme.test', password: 'Personel-Parola-1' })).id
    await cmd('base.set-user-roles.v1', { userId: user, roleIds: [role.id] })
    const o = await order()
    await expect(run('plan-order', { id: o.id, version: o.version, mode: 'carrier', carrierId, plate: '41 DP 040' }, user)).rejects.toThrow('stock.order.request')
    expect(await getOrder(o.id)).toMatchObject({ status: 'requested', tripId: null })
  })
})
