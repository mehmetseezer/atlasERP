/** Nakliye, tekrar eden iş (ADR-0078): hat fiyatı, düzenli işler ve imzalı irsaliye şartı. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
const EVERY = { mon: true, tue: true, wed: true, thu: true, fri: true, sat: true, sun: true }

interface Order {
  id: string
  version: number
  number: string
  status: string
  customerRef: string
  loadOn: string
  unloadOn: string | null
  saleAmount: string | null
  tripId: string | null
  podOn: string | null
  stops: Array<{ place: string; result?: string }>
}

describe('Nakliye · tekrar eden iş', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  let customer: string
  let carrierId: string
  const q = <T>(name: string, input: unknown) => harness.query<T>(`logistics.${name}.v1`, input, companyId)
  const run = <T = Order>(name: string, input: unknown) => harness.dispatch<T>(`logistics.${name}.v1`, input, companyId)
  const order = (over: Record<string, unknown> = {}) => run('create-order', { customerId: customer, ownerId: admin, loadPlace: 'Gebze, Kocaeli', loadOn: day(), unloadPlace: 'Bornova, İzmir', unloadOn: day(2), loadType: 'full', cargo: 'Koli', ...over })
  const get = (id: string) => q<Order>('get-order', { id })
  const done = async (plate: string) => {
    const o = await order({ saleAmount: '20000' })
    const { tripId } = await run('plan-order', { id: o.id, version: o.version, mode: 'carrier', carrierId, plate, purchaseAmount: '10000' })
    await run('depart-trip', { id: tripId, version: (await q<{ version: number }>('get-trip', { id: tripId })).version })
    await run('deliver-order', { id: o.id, version: (await get(o.id)).version, deliveredOn: day(), deliveredTo: 'Ali Kaya' })
    return get(o.id)
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'fleet', 'logistics'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Lojistik A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    admin = (await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId))[0]!.id
    const partner = async (name: string, role: string, tax: string) => (await harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'DE', foreignTaxId: tax, roles: [role] }, companyId)).id
    customer = await partner('Delta Gıda GmbH', 'customer', 'DE100000001')
    carrierId = (await run('create-carrier', { partnerId: await partner('Yılmaz Nakliyat', 'supplier', 'DE100000002'), name: 'Yılmaz Nakliyat', kind: 'company', licence: 'K1', active: true })).id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
  }, 120_000)
  afterAll(() => harness?.close())

  it('satışı boş işe hat fiyatı yazılır; yazılan ya da sonradan boşaltılan tutar değişmez', async () => {
    await run('create-rate', { customerId: customer, loadPlace: 'Kocaeli', unloadPlace: 'İzmir', basis: 'ton', price: '1500', validFrom: day(-10) })
    const waiting = await order()
    expect(waiting.saleAmount).toBeNull()
    expect((await web.get(`/logistics/orders/${waiting.id}`)).text).toContain('tutar için ağırlığı ya da paleti yazın')
    const input = { customerId: customer, ownerId: admin, loadPlace: 'Gebze, Kocaeli', loadOn: day(), unloadPlace: 'Bornova, İzmir', loadType: 'full', cargo: 'Koli', weightKg: '12000' }
    const priced = await run('update-order', { ...input, id: waiting.id, version: waiting.version })
    expect(priced.saleAmount).toBe('18000.00')
    expect((await run('update-order', { ...input, id: priced.id, version: priced.version })).saleAmount).toBeNull()
    expect((await order({ weightKg: '12000', saleAmount: '9000' })).saleAmount).toBe('9000')
    expect((await order({ weightKg: '12000', unloadPlace: 'Ankara' })).saleAmount).toBeNull()
  })

  it('düzenli iş günleri bir kez açar, durakları ve hat fiyatını taşır', async () => {
    const sample = await order({ weightKg: '10000', saleAmount: '7000', customerRef: 'PO-1', stops: [{ kind: 'unload', place: 'Susurluk' }] })
    await expect(run('create-schedule', { name: 'Günsüz', orderId: sample.id, leadDays: 2, startsOn: day() })).rejects.toThrow()
    const s = await run<{ id: string; version: number }>('create-schedule', { name: 'Günlük İzmir', orderId: sample.id, ...EVERY, leadDays: 2, startsOn: day(), active: true })
    const { opened } = await run<{ opened: string[] }>('open-scheduled-orders', { id: s.id })
    expect(opened).toHaveLength(2)
    const made = (await q<Order[]>('list-orders', {})).filter((o) => opened.includes(o.number)).sort((a, b) => (a.loadOn < b.loadOn ? -1 : 1))
    expect(made[0]).toMatchObject({ loadOn: day(1), unloadOn: day(3), saleAmount: '15000.00', customerRef: '', status: 'requested', stops: [{ place: 'Susurluk' }] })
    // Silinen iş yeniden açılmaz
    await run('delete-order', { id: made[0]!.id })
    expect((await run<{ opened: string[] }>('open-scheduled-orders', { id: s.id })).opened).toEqual([])
    const page = await web.get(`/logistics/schedules/${s.id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Son açılan yükleme günü')
    for (const path of ['rates', 'rates/new', 'schedules', 'schedules/new', 'settings', 'workspace']) expect((await web.get(`/logistics/${path}`)).status, path).toBe(200)
  })

  it('şart açıkken imzalı irsaliye dönmeden fatura kesilmez', async () => {
    const o = await done('34 ABC 01')
    const settings = await q<Record<string, unknown>>('get-settings', {})
    await run('update-settings', { ...settings, requirePod: true })
    await expect(run('invoice-order', { id: o.id, version: o.version })).rejects.toThrow('imzalı irsaliye')
    await expect(run('invoice-orders', { ids: [o.id] })).rejects.toThrow('imzalı irsaliye')
    expect((await web.get('/logistics/orders/invoicing')).text).toContain('İmzalı irsaliye bekleniyor')
    expect((await web.get('/logistics/workspace')).text).toContain('İmzalı irsaliyesi bekleyen işler')
    await expect(run('receive-order-pod', { id: o.id, version: o.version, receivedOn: day(1) })).rejects.toThrow()
    expect((await web.get(`/logistics/orders/${o.id}`)).text).toContain('data-testid="order-pod"')
    const got = await run('receive-order-pod', { id: o.id, version: o.version, receivedOn: day() })
    expect(got.podOn).toBe(day())
    expect((await run('invoice-order', { id: o.id, version: got.version })).status).toBe('invoiced')
  })
})
