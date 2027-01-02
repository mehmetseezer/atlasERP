/** Nakliye, saha işleri (ADR-0080): takip sayfası, konum, belgeler, kapasite ve çakışma, hasar, karne ve tehlikeli madde. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Order {
  id: string
  version: number
  number: string
  tripId: string | null
  trackingToken: string
}
interface Trip {
  id: string
  version: number
  number: string
  token: string
  carrierVehicleId: string
  position: { lat: string } | null
}
interface Claim {
  id: string
  version: number
  invoiceId: string | null
}

describe('Nakliye · saha işleri', () => {
  let harness: HttpHarness
  let web: CookieClient
  let guest: CookieClient
  let companyId: string
  let admin: string
  let customer: string
  let carrierId: string
  const q = <T>(name: string, input: unknown) => harness.query<T>(`logistics.${name}.v1`, input, companyId)
  const run = <T = Order>(name: string, input: unknown) => harness.dispatch<T>(`logistics.${name}.v1`, input, companyId)
  const order = (over: Record<string, unknown> = {}) => run('create-order', { customerId: customer, ownerId: admin, loadPlace: 'Gebze, Kocaeli', loadOn: day(), unloadPlace: 'Bornova, İzmir', unloadOn: day(1), loadType: 'full', cargo: 'Koli', saleAmount: '20000', ...over })
  const get = (id: string) => q<Order>('get-order', { id })
  const trip = (id: string) => q<Trip>('get-trip', { id })
  const planned = async (plate: string, over: Record<string, unknown> = {}) => {
    const o = await order(over)
    const { tripId } = await run('plan-order', { id: o.id, version: o.version, mode: 'carrier', carrierId, plate, purchaseAmount: '12345' })
    return { o: await get(o.id), t: await trip(tripId!) }
  }
  const depart = async (id: string) => run<Trip>('depart-trip', { id, version: (await trip(id)).version })
  const deliver = async (id: string, over: Record<string, unknown> = {}) => run('deliver-order', { id, version: (await get(id)).version, deliveredOn: day(), deliveredTo: 'Ali Kaya', ...over })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'fleet', 'logistics'] })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Lojistik A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password } })).companyId
    admin = (await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId))[0]!.id
    const partner = async (name: string, roles: string[], tax: string) => (await harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'DE', foreignTaxId: tax, roles }, companyId)).id
    customer = await partner('Delta Gıda GmbH', ['customer'], 'DE100000001')
    carrierId = (await run('create-carrier', { partnerId: await partner('Yılmaz Nakliyat', ['supplier', 'customer'], 'DE100000002'), name: 'Yılmaz Nakliyat', kind: 'company', licence: 'K1', active: true })).id
    web = harness.client()
    guest = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
  }, 120_000)
  afterAll(() => harness?.close())

  it('müşteri takip sayfasında yükünü ve konumu görür, tutarı ve nakliyeciyi görmez', async () => {
    const { o, t } = await planned('34 TKP 01', { stops: [{ kind: 'unload', place: 'Susurluk' }] })
    const { trackingToken } = await run('open-order-tracking', { id: o.id })
    const path = `/logistics/track/${trackingToken}`
    expect((await guest.get(path)).text).toContain('Araç hazır')
    const driver = `/logistics/driver/${t.token}`
    expect((await guest.post(driver, { action: 'position', lat: '39.91', lng: '28.15' })).status).toBe(422)
    await depart(t.id)
    const page = await guest.get(driver)
    expect(page.text).toContain('Konumumu gönder')
    expect(page.headers.get('permissions-policy')).toContain('geolocation=(self)')
    expect((await guest.post(driver, { action: 'position', lat: '139.91', lng: '28.15' })).status).toBe(422)
    expect((await guest.post(driver, { action: 'position', lat: '39.91', lng: '28.15' })).text).toContain('Konumunuz firmaya ulaştı')
    const seen = (await guest.get(path)).text
    for (const text of ['Yolda', '34TKP01', 'Susurluk', 'query=39.91%2C28.15']) expect(seen).toContain(text)
    for (const text of ['Yılmaz', '12345', '12.345', '20.000', 'Delta']) expect(seen).not.toContain(text)
    expect((await web.get(`/logistics/trips/${t.id}`)).text).toContain('data-testid="trip-position"')
    await deliver(o.id)
    expect((await trip(t.id)).position).toBeNull()
    expect((await guest.get(path)).text).toContain('teslim alan Ali Kaya')
    await run('close-order-tracking', { id: o.id })
    expect((await guest.get(path)).status).toBe(404)
  })

  it('taşıma talimatı ve teslim tutanağı PDF olarak iner', async () => {
    const { o, t } = await planned('34 PDF 01')
    for (const path of [`trips/${t.id}/instruction`, `orders/${o.id}/delivery-note`]) {
      const file = await web.get(`/logistics/${path}`)
      expect(file.status, path).toBe(200)
      expect(file.headers.get('content-type')).toContain('application/pdf')
      expect(file.text.startsWith('%PDF')).toBe(true)
    }
  })

  it('fazla yük ve aynı günlerdeki başka sefer uyarılır', async () => {
    const { t } = await planned('34 KAP 01', { weightKg: '26000' })
    const vehicle = await q<{ version: number }>('get-carrier-vehicle', { id: t.carrierVehicleId })
    await run('update-carrier-vehicle', { id: t.carrierVehicleId, version: vehicle.version, plate: '34 KAP 01', carrierId, ownership: 'own', capacityKg: 24000, active: true })
    const second = await planned('34 KAP 01')
    const checks = await q<Array<{ state: string; detail: string }>>('get-trip-checks', { id: t.id })
    const warned = checks.filter((c) => c.state === 'warn').map((c) => c.detail)
    expect(warned).toEqual(['26.000 kg, aracın kapasitesi 24.000 kg', `Aynı günlerde ${second.t.number} seferinde`])
  })

  it('tehlikeli maddede belgeler ve U-ETDS numarası aranır', async () => {
    await expect(order({ unNo: '12' })).rejects.toThrow()
    const plain = await planned('34 TMD 00')
    await expect(run('record-trip-uetds', { id: plain.t.id, version: plain.t.version, number: 'U-1' })).rejects.toThrow('tehlikeli madde yok')
    const { t } = await planned('34 TMD 01', { unNo: '1203' })
    const labels = async () => (await q<Array<{ label: string; state: string }>>('get-trip-checks', { id: t.id })).filter((c) => c.state === 'missing').map((c) => c.label)
    expect(await labels()).toContain('Tehlikeli madde taşıt uygunluk belgesi')
    await depart(t.id)
    expect(await labels()).toContain('U-ETDS bildirimi')
    expect((await web.get('/logistics/workspace')).text).toContain('U-ETDS bildirimi bekleyen seferler')
    await run('record-trip-uetds', { id: t.id, version: (await trip(t.id)).version, number: 'U-1' })
    expect(await labels()).not.toContain('U-ETDS bildirimi')
    expect((await web.get(`/logistics/trips/${t.id}`)).text).toContain('UN 1203')
  })

  it('hasar nakliyeciye faturalanır, kalan zarar işte ve karne nakliyecide görünür', async () => {
    const { o, t } = await planned('34 HSR 01')
    await depart(t.id)
    await deliver(o.id, { deliveryResult: 'damaged', deliveryNote: '3 koli ezik' })
    expect((await web.get(`/logistics/claims/new?order=${o.id}`)).text).toContain('3 koli ezik')
    const input = { orderId: o.id, kind: 'damaged', foundOn: day(), description: '3 koli ezik', claimAmount: '9000', liable: 'carrier', recoverAmount: '5000', ownerId: admin }
    const claim = await run<Claim>('create-claim', input)
    await expect(run('recharge-claim', { id: claim.id, version: claim.version })).rejects.toThrow('kabul edilince')
    const accepted = await run<Claim>('accept-claim', { id: claim.id, version: claim.version, agreedAmount: '8000' })
    const charged = await run<Claim>('recharge-claim', { id: claim.id, version: accepted.version })
    const invoice = await harness.query<{ partnerId: string; totals: { subtotal: string; total: string } }>('finance.get-invoice.v1', { id: charged.invoiceId }, companyId)
    expect(Number(invoice.totals.total)).toBe(5000)
    await expect(run('recharge-claim', { id: claim.id, version: charged.version })).rejects.toThrow('zaten var')
    expect(Number(await q('get-order-claim-loss', { id: o.id }))).toBe(3000)
    const page = (await web.get(`/logistics/orders/${o.id}`)).text
    expect(page).toContain('Hasar zararı (TL)')
    expect((await web.get(`/logistics/claims/${claim.id}`)).text).toContain('Yansıtma faturasını aç')
    const [score] = await q<Array<Record<string, unknown>>>('list-carrier-scores', {})
    expect(score).toMatchObject({ name: 'Yılmaz Nakliyat', onTimePercent: 100, problems: 1, claims: 1 })
    for (const path of ['carriers/scorecard', 'claims', 'claims/reports/losses', 'settings', 'orders/new']) expect((await web.get(`/logistics/${path}`)).status, path).toBe(200)
    expect(page).toContain('3 koli ezik')
  })
})
