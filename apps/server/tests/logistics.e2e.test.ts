/** logistics modülü: araç atama, belge denetimi, kâr, şoför bağlantısı, teklif ve faturalar. */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Personel-Parola-1'
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Doc {
  id: string
  version: number
  status: string
}
interface Order extends Doc {
  number: string
  tripId: string | null
  cost: string | null
  profit: string | null
  deliveredTo: string
  invoiceId: string | null
}
interface Trip extends Doc {
  number: string
  plate: string
  source: string
  revenue: string | null
  cost: string | null
  profit: string | null
  token: string
  carrierVehicleId: string | null
  carrierDriverId: string | null
  purchaseAmount: string | null
  billId: string | null
  billNo: string
  billedAmount: string | null
}
interface Check {
  label: string
  state: string
}

describe('Nakliye', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  let planner: string
  let customer: string
  let modelId: string
  let carrierId: string
  let carrierPartner: string
  let next = 0

  const run = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`logistics.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`logistics.${name}.v1`, input, companyId, user)
  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const notices = (user: string, kind: string) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare('SELECT title, body, link FROM core_notifications WHERE user_id = ? AND kind LIKE ?').all(user, kind) as Array<{ title: string; body: string; link: string }>
    file.close()
    return rows
  }
  const order = (over: Record<string, unknown> = {}) =>
    run<Order>('create-order', { customerId: customer, ownerId: planner, saleAmount: '20000', loadPlace: 'Gebze, Kocaeli', loadOn: day(), unloadPlace: 'Kemalpaşa, İzmir', loadType: 'full', cargo: `Koli ${++next}`, ...over })
  const getOrder = (id: string) => ask<Order>('get-order', { id })
  const getTrip = (id: string) => ask<Trip>('get-trip', { id })
  const plan = (o: Order, input: Record<string, unknown>) => run<Order>('plan-order', { id: o.id, version: o.version, ...input })
  const step = <T = Doc>(name: string, d: Doc, more: Record<string, unknown> = {}) => run<T>(name, { id: d.id, version: d.version, ...more })
  const vehicle = async () => {
    const v = await cmd('fleet.create-vehicle.v1', { plate: `34 NAK ${100 + ++next}`, modelId, fuelType: 'diesel', usage: 'commercial', ownership: 'owned', managerId: admin })
    if (v.status !== 'active') await cmd('fleet.activate-vehicle.v1', { id: v.id, version: v.version })
    return v.id
  }
  const inspection = (vehicleId: string, to: number) => cmd('fleet.create-compliance.v1', { vehicleId, type: 'inspection', validFrom: day(-365), validTo: day(to) })
  const partner = async (name: string, roles: string[], tax: string) => withInvoiceAddress(harness, companyId, (await cmd('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'DE', foreignTaxId: tax, roles })).id)
  const publicPost = (token: string, form: Record<string, string>) => harness.client().request('POST', `/logistics/driver/${token}`, { form })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'purchase', 'fleet', 'logistics'], env: { PUBLIC_LINK_RATE_LIMIT_PER_MINUTE: '60' } })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Lojistik A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    const role = await cmd('base.create-role.v1', { name: 'Operasyon', permissions: ['logistics.workspace.read', 'logistics.order.read', 'logistics.trip.read'] })
    planner = (await cmd('base.create-user.v1', { name: 'Operasyon', email: 'operasyon@acme.test', password: PASSWORD })).id
    await cmd('base.set-user-roles.v1', { userId: planner, roleIds: [role.id] })
    admin = (await harness.query<Array<{ id: string; email: string }>>('base.list-users.v1', {}, companyId)).find((u) => u.email === ADMIN.email)!.id
    customer = await partner('Gizli Müşteri GmbH', ['customer'], 'DE100000001')
    carrierPartner = await partner('Yılmaz Nakliyat', ['supplier'], 'DE100000002')
    carrierId = (await run('create-carrier', { partnerId: carrierPartner, name: 'Yılmaz Nakliyat', kind: 'company', licence: 'K1', active: true })).id
    modelId = (await cmd('fleet.create-vehicle-model.v1', { brand: 'Ford', name: 'Trucks', body: 'truck', active: true })).id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kendi aracıyla: araç atanır, yola çıkar, teslimle sefer kapanır ve müşteri faturası açılır', async () => {
    const vehicleId = await vehicle()
    await inspection(vehicleId, 100)
    const o = await order()
    const assign = await web.get(`/logistics/orders/${o.id}/assign`)
    expect(assign.status).toBe(200)
    expect(assign.text).toContain('Bu aracı gönder')
    const posted = await web.post(`/logistics/orders/${o.id}/plan`, { mode: 'own', vehicleId, version: String(o.version) })
    expect(posted.status).toBe(303)
    const planned = await getOrder(o.id)
    expect(planned).toMatchObject({ status: 'planned' })
    const trip = await getTrip(planned.tripId!)
    expect(posted.headers.get('location')).toContain(trip.id)
    expect(trip).toMatchObject({ source: 'own', status: 'planned', revenue: '20000.00' })
    // Aynı gün başka sefere verilen araç seçim listesinde belirtilir.
    const other = await order()
    const choices = await ask<{ vehicles: Array<{ value: string; label: string }> }>('get-plan-choices', { orderId: other.id })
    expect(choices.vehicles.find((v) => v.value === vehicleId)!.label).toContain(trip.number)

    await step('depart-trip', trip)
    const moving = await getOrder(o.id)
    expect(moving.status).toBe('in_transit')
    await expect(step('deliver-order', moving, { deliveredOn: day(1), deliveredTo: 'Ali' })).rejects.toThrow()
    await step('deliver-order', moving, { deliveredOn: day(), deliveredTo: 'Ali Veli' })
    expect((await getTrip(trip.id)).status).toBe('completed')
    const invoiced = await step<Order>('invoice-order', await getOrder(o.id))
    expect(invoiced.status).toBe('invoiced')
    const invoice = await harness.query<{ partnerId: string; lines: Array<{ unitPrice: unknown }> }>('finance.get-invoice.v1', { id: invoiced.invoiceId }, companyId)
    expect(invoice.partnerId).toBe(customer)
    // Fatura dururken geri alınamaz.
    await expect(step('uninvoice-order', invoiced)).rejects.toThrow()
  })

  it('piyasadan araç: satış ve alış fiyatından kâr çıkar, plaka nakliyeciye kaydedilir, parsiyel iş maliyeti böler', async () => {
    const first = await plan(await order(), { mode: 'carrier', carrierId, purchaseAmount: '15000', plate: '41 yt 900' })
    const trip = await getTrip(first.tripId!)
    expect(trip).toMatchObject({ plate: '41YT900', cost: '15000.00', profit: '5000.00' })
    expect(first).toMatchObject({ cost: '15000.00', profit: '5000.00' })
    const second = await plan(await order({ saleAmount: '5000', loadType: 'partial' }), { mode: 'trip', tripId: trip.id })
    expect(second).toMatchObject({ cost: '3000.00', profit: '2000.00' })
    expect(await getOrder(first.id)).toMatchObject({ cost: '12000.00', profit: '8000.00' })
    expect(await getTrip(trip.id)).toMatchObject({ revenue: '25000.00', profit: '10000.00' })
    // Aynı plaka ikinci kez açılmaz.
    const again = await plan(await order(), { mode: 'carrier', carrierId, plate: '41YT900' })
    expect((await getTrip(again.tripId!)).carrierVehicleId).toBe(trip.carrierVehicleId)
    // İptal edilen seferin işleri yeniden araç bekler.
    await step('cancel-trip', await getTrip(again.tripId!), { cancelReason: 'Araç gelmedi' })
    expect(await getOrder(again.id)).toMatchObject({ status: 'requested', tripId: null, cost: null })
  })

  it('ara duraklar formdan girilir; seferde ve şoför sayfasında rota sırayla görünür', async () => {
    const o = await order({ loadAddress: 'Liman Yolu 5' })
    const form = { customerId: customer, ownerId: planner, loadPlace: 'Gebze, Kocaeli', loadAddress: 'Liman Yolu 5', loadOn: day(), unloadPlace: 'Kemalpaşa, İzmir', loadType: 'full', cargo: 'Koli', saleAmount: '20000' }
    const bad = await web.post(`/logistics/orders/${o.id}`, { ...form, version: String(o.version), lineCount: '1', l0_kind: 'unload', l0_address: 'Yeri yazılmadı' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('Yeri yazılmadı')
    const saved = await web.post(`/logistics/orders/${o.id}`, { ...form, version: String(o.version), lineCount: '4', l0_kind: 'load', l0_place: 'Gemlik, Bursa', l2_kind: 'unload', l2_place: 'Akhisar, Manisa', l2_contact: 'Derya Ak', l3_kind: 'unload' })
    expect(saved.status).toBe(303)
    const withStops = await ask<Order & { stops: Array<{ kind: string; place: string }> }>('get-order', { id: o.id })
    expect(withStops.stops.map((s) => [s.kind, s.place])).toEqual([['load', 'Gemlik, Bursa'], ['unload', 'Akhisar, Manisa']])
    expect((await web.get(`/logistics/orders/${o.id}`)).text).toContain('value="Akhisar, Manisa"')
    const trip = await getTrip((await plan(withStops, { mode: 'carrier', carrierId, plate: '41 RT 001' })).tripId!)
    for (const text of [(await web.get(`/logistics/trips/${trip.id}`)).text, (await harness.client().get(`/logistics/driver/${trip.token}`)).text]) {
      const at = ['Gebze, Kocaeli', 'Gemlik, Bursa', 'Akhisar, Manisa', 'Kemalpaşa, İzmir'].map((p) => text.indexOf(p, text.indexOf('data-route')))
      expect(at.every((x, i) => x > (at[i - 1] ?? 0))).toBe(true)
      expect(text).toContain('https://www.google.com/maps/dir/?api=1')
      expect(text).not.toContain('<iframe')
    }
    // Anahtar girilince harita sefer ekranında açılır; şoför sayfasına anahtar yazılmaz.
    const settings = await ask<Record<string, unknown>>('get-settings')
    await expect(run('update-settings', { ...settings, mapKey: 'kısa' })).rejects.toThrow()
    const mapKey = 'ornek-harita-anahtari-123'
    await run('update-settings', { ...settings, mapKey })
    const page = await web.get(`/logistics/trips/${trip.id}`)
    expect(page.text).toContain(`src="https://www.google.com/maps/embed/v1/directions?key=${mapKey}`)
    expect(page.headers.get('content-security-policy')).toContain('frame-src \'self\' https://www.google.com/maps/embed/')
    expect((await harness.client().get(`/logistics/driver/${trip.token}`)).text).not.toContain(mapKey)
  })

  it('yalnız kendi yükünü taşıyabilen nakliyeciye iş verilmez', async () => {
    const own = await partner('Kendi Yükü Ltd', ['supplier'], 'DE100000003')
    const k2 = await run('create-carrier', { partnerId: own, name: 'Kendi Yükü', kind: 'company', licence: 'K2', active: true })
    await expect(plan(await order(), { mode: 'carrier', carrierId: k2.id })).rejects.toThrow()
  })

  it('süresi dolan belge çıkışı durdurur, yenisi girilince eskisi kapanır ve çıkış açılır', async () => {
    const o = await plan(await order(), { mode: 'carrier', carrierId, purchaseAmount: '1000', plate: '41 BL 001' })
    const trip = await getTrip(o.tripId!)
    const paper = { owner: 'carrier_vehicle', carrierVehicleId: trip.carrierVehicleId, type: 'inspection', responsibleId: planner }
    const old = await run('create-document', { ...paper, validTo: day(-1) })
    const checks = await ask<Check[]>('get-trip-checks', { id: trip.id })
    expect(checks.find((c) => c.label === 'Muayene')!.state).toBe('expired')
    expect(checks.find((c) => c.label === 'Ruhsat')!.state).toBe('missing')
    await expect(step('depart-trip', trip)).rejects.toThrow(/Muayene/)
    const page = await web.get(`/logistics/trips/${trip.id}`)
    expect(page.text).toContain('Süresi doldu')
    expect(page.text).toContain('Belge ekle')
    await run('create-document', { ...paper, validTo: day(200) })
    expect((await ask<Doc>('get-document', { id: old.id })).status).toBe('replaced')
    expect((await step('depart-trip', trip)).status).toBe('on_road')
  })

  it('filodaki muayenesi dolan kendi aracı da durur; şoför bağlantısından da çıkamaz', async () => {
    const vehicleId = await vehicle()
    await inspection(vehicleId, -2)
    const trip = await getTrip((await plan(await order(), { mode: 'own', vehicleId })).tripId!)
    await expect(step('depart-trip', trip)).rejects.toThrow(/Muayene/)
    expect((await publicPost(trip.token, { action: 'depart' })).status).toBe(422)
    expect((await getTrip(trip.id)).status).toBe('planned')
  })

  it('şoför bağlantısı: nakliyeci aracını bildirir, yola çıkar, teslim eder; fiyat ve müşteri adı görünmez', async () => {
    const o = await plan(await order({ saleAmount: '33333' }), { mode: 'carrier', carrierId, purchaseAmount: '27777' })
    const trip = await getTrip(o.tripId!)
    const visitor = harness.client()
    const path = `/logistics/driver/${trip.token}`
    const page = await visitor.get(path)
    expect(page.status).toBe(200)
    for (const secret of ['Gizli Müşteri', '33.333', '33333', '27.777', '27777']) expect(page.text).not.toContain(secret)
    expect(page.text).not.toContain('yola çıktım')
    expect((await publicPost(trip.token, { action: 'details', plate: '', driverName: 'Can' })).status).toBe(422)
    const told = await publicPost(trip.token, { action: 'details', plate: '35 can 35', driverName: 'Can Demir', driverPhone: '0532 555 00 00', nationalId: '10000000146' })
    expect(told.status).toBe(200)
    expect(told.text).toContain('yola çıktım')
    expect(told.text).not.toContain('10000000146')
    expect(await getTrip(trip.id)).toMatchObject({ plate: '35CAN35' })
    expect((await publicPost(trip.token, { action: 'depart' })).text).toContain('Teslim ettim')
    // Başka seferin işi bu bağlantıdan teslim edilemez.
    const foreign = await order()
    expect((await publicPost(trip.token, { action: 'deliver', orderId: foreign.id, deliveredTo: 'X' })).status).toBe(422)
    await publicPost(trip.token, { action: 'problem', note: 'Lastik patladı' })
    await publicPost(trip.token, { action: 'deliver', orderId: o.id, deliveredTo: 'Depo sorumlusu' })
    expect(await getOrder(o.id)).toMatchObject({ status: 'delivered', deliveredTo: 'Depo sorumlusu' })
    expect((await getTrip(trip.id)).status).toBe('completed')
    expect((await visitor.get(path)).status).toBe(404)
    expect(notices(planner, 'logistics.driver-report').map((n) => n.title)).toEqual(['Nakliyeci aracını bildirdi', 'Araç yola çıktı', 'Şoför sorun bildirdi', 'Yük teslim edildi'])
    // Bildirim komutu oturum açmış kullanıcıya kapalıdır.
    await expect(run('report-from-driver', { tripId: trip.id, action: 'problem', note: 'x' }, admin)).rejects.toThrow()
  })

  it('yenilenen bağlantının eskisi açılmaz', async () => {
    const trip = await getTrip((await plan(await order(), { mode: 'carrier', carrierId })).tripId!)
    const renewed = await web.post(`/logistics/trips/${trip.id}/renew-link`)
    expect(renewed.status).toBe(200)
    expect((await harness.client().get(`/logistics/driver/${trip.token}`)).status).toBe(404)
    expect((await harness.client().get(`/logistics/driver/${(await getTrip(trip.id)).token}`)).status).toBe(200)
  })

  it('kabul edilen teklif seferi açar, öbür teklifi kapatır', async () => {
    const o = await order()
    const offer = (amount: string) => run('create-offer', { orderId: o.id, carrierId, amount })
    const [low, high] = [await offer('14000'), await offer('16000')]
    await step('accept-offer', low)
    expect((await ask<Doc>('get-offer', { id: high.id })).status).toBe('rejected')
    expect(await getOrder(o.id)).toMatchObject({ status: 'planned', cost: '14000.00', profit: '6000.00' })
    await expect(offer('1')).rejects.toThrow()
  })

  it('nakliyeci faturası anlaşılan tutardan bir kez açılır; sonra tutar değişmez', async () => {
    const trip = await getTrip((await plan(await order(), { mode: 'carrier', carrierId, purchaseAmount: '15000' })).tripId!)
    const posted = await web.post(`/logistics/trips/${trip.id}/bill`, { version: String(trip.version) })
    expect(posted.headers.get('location')).toMatch(/^\/finance\/bills\//)
    const billId = posted.headers.get('location')!.split('/').pop()
    const bill = await harness.query<{ partnerId: string; status: string }>('finance.get-vendor-bill.v1', { id: billId }, companyId)
    expect(bill).toMatchObject({ partnerId: carrierPartner, status: 'draft' })
    const billed = await getTrip(trip.id)
    await expect(step('create-trip-bill', billed)).rejects.toThrow()
    await expect(step('update-trip', billed, { source: 'carrier', carrierId, purchaseAmount: '1', departsOn: day(), managerId: planner, lines: [] })).rejects.toThrow(/faturası/)
  })

  describe('nakliyeci faturasının sefere dönüşü (ADR-0075)', () => {
    const settle = async () => expect((await harness.drainOutbox()).dead).toBe(0)
    const market = async (amount = '15000') => getTrip((await plan(await order(), { mode: 'carrier', carrierId, purchaseAmount: amount })).tripId!)
    const incoming = (unitPrice: string, no: string) => cmd('finance.create-vendor-bill.v1', { partnerId: carrierPartner, invoiceDate: day(), supplierInvoiceNo: no, lines: [{ description: 'Navlun', qty: '1', unitPrice, accountRole: 'service_cost', taxIds: [] }] })
    const post = (b: Doc) => cmd('finance.post-vendor-bill.v1', { id: b.id, version: b.version })
    const bill = (id: string) => harness.query<Doc & { lines: Array<{ accountRole: string }> }>('finance.get-vendor-bill.v1', { id }, companyId)

    it('seferden açılan taslak silinince sefer yeniden faturalanır; kesinleşince numarası ve gerçek tutarı yazılır', async () => {
      const trip = await market()
      await step('create-trip-bill', trip)
      const first = await bill((await getTrip(trip.id)).billId!)
      expect(first.lines[0]!.accountRole).toBe('service_cost')
      await cmd('finance.delete-vendor-bill.v1', { id: first.id })
      await settle()
      const open = await getTrip(trip.id)
      expect(open).toMatchObject({ billId: null, billedAmount: null })
      await step('create-trip-bill', open)
      const draft = await bill((await getTrip(trip.id)).billId!)
      const edited = await cmd('finance.save-vendor-bill-lines.v1', { id: draft.id, version: draft.version, lines: [{ description: 'Navlun', qty: '1', unitPrice: '16000', accountRole: 'service_cost', taxIds: [] }] })
      const numbered = await cmd('finance.update-vendor-bill.v1', { id: draft.id, version: edited.version, partnerId: carrierPartner, invoiceDate: day(), supplierInvoiceNo: 'YLM-1' })
      await post(numbered)
      await settle()
      expect(await getTrip(trip.id)).toMatchObject({ billNo: 'YLM-1', billedAmount: '16000.00', cost: '16000.00', profit: '4000.00' })
      expect(JSON.stringify(notices(admin, 'logistics.bill-difference') .concat(notices(planner, 'logistics.bill-difference')))).toContain(trip.number)
      const screen = await web.get(`/logistics/trips/${trip.id}`)
      expect(screen.text).toContain('Fatura anlaşılandan')
      expect((await web.get(`/finance/bills/${draft.id}`)).text).toContain(trip.number)
    })

    it('nakliyecinin kestiği fatura iki sefere bölünür; fazlası bağlanmaz, iptal seferleri açar', async () => {
      const [a, b] = [await market('7000'), await market('5000')]
      const draft = await incoming('12000', 'YLM-2')
      const choices = await ask<Array<{ id: string; remaining: string }>>('list-trip-bill-choices', { id: a.id })
      expect(choices.find((c) => c.id === draft.id)).toMatchObject({ remaining: '12000.00' })
      const posted = await web.post(`/logistics/trips/${a.id}/link-bill`, { version: String(a.version), billId: draft.id, amount: '7000' })
      expect(posted.status).toBe(303)
      expect((await web.post(`/logistics/trips/${b.id}/link-bill`, { version: String(b.version), billId: draft.id, amount: '5001' })).status).toBe(422)
      await step('link-trip-bill', b, { billId: draft.id })
      expect(await getTrip(a.id)).toMatchObject({ billId: draft.id, billedAmount: null })
      const final = await post(draft)
      await settle()
      expect(await getTrip(a.id)).toMatchObject({ billedAmount: '7000.00', billNo: 'YLM-2' })
      expect(await getTrip(b.id)).toMatchObject({ billedAmount: '5000.00' })
      expect((await ask<Array<{ id: string }>>('list-trip-bill-choices', { id: (await market()).id })).some((c) => c.id === draft.id)).toBe(false)
      await expect(run('unlink-trip-bill', { id: b.id, version: 1 })).rejects.toThrow()
      await cmd('finance.cancel-vendor-bill.v1', { id: final.id, version: final.version, reason: 'Yanlış fatura' })
      await settle()
      for (const t of [a, b]) expect(await getTrip(t.id)).toMatchObject({ billId: null, billNo: '', billedAmount: null })
      expect((await getTrip(a.id)).cost).toBe('7000.00')
    })

    it('müşteri faturası taslağı silinince iş yeniden faturalanacak olur', async () => {
      const o = await plan(await order(), { mode: 'carrier', carrierId, purchaseAmount: '9000' })
      await step('depart-trip', await getTrip(o.tripId!))
      await step('deliver-order', await getOrder(o.id), { deliveredOn: day(), deliveredTo: 'Ali' })
      const invoiced = await step<Order>('invoice-order', await getOrder(o.id))
      const draft = await harness.query<Doc>('finance.get-invoice.v1', { id: invoiced.invoiceId }, companyId)
      await cmd('finance.delete-invoice.v1', { id: draft.id })
      await settle()
      expect(await getOrder(o.id)).toMatchObject({ status: 'delivered', invoiceId: null })
    })

    it('satın alma raporu siparişsiz alımı tedarikçiyle gösterir', async () => {
      const report = await harness.query<{ withoutOrder: Array<{ supplierId: string; billCount: number; totalLocal: string }> }>('purchase.get-report.v1', {}, companyId)
      expect(report.withoutOrder.find((r) => r.supplierId === carrierPartner)).toMatchObject({ billCount: 1 })
      expect((await web.get('/purchase/reports')).text).toContain('Siparişsiz alımlar')
    })
  })

  it('şirket belgesi için süre yaklaşınca ve geçince sorumluya bildirim gider', async () => {
    for (const offset of [30, 3, -1, 12]) await run('create-document', { owner: 'company', type: 'other', title: `Belge ${offset}`, validTo: day(offset), responsibleId: planner })
    await run('send-document-reminders', {})
    const sent = JSON.stringify(notices(planner, 'logistics.document-%'))
    for (const offset of [30, 3, -1]) expect(sent).toContain(`Belge ${offset}`)
    expect(sent).not.toContain('Belge 12')
  })

  it('ekranlar açılır; kısıtlı kullanıcı yalnızca iznini görür', async () => {
    const some = await order()
    for (const path of ['workspace', 'orders', 'orders/new', 'orders/board', 'orders/calendar', `orders/${some.id}`, 'trips', 'trips/new', 'trips/calendar', 'trips/reports/profit', 'orders/reports/customers', 'offers', `offers/new?order=${some.id}`, 'carriers', 'carrier-vehicles', 'carrier-drivers', 'documents', 'documents/new?owner=carrier&ownerId=x&type=licence', 'documents/calendar', 'settings'])
      expect([path, (await web.get(`/logistics/${path}`)).status]).toEqual([path, 200])
    const member = harness.client()
    await member.login('operasyon@acme.test', PASSWORD)
    await member.get('/')
    expect((await member.get('/logistics/workspace')).status).toBe(200)
    expect((await member.get(`/logistics/orders/${some.id}/assign`)).status).toBe(403)
    expect((await member.get(`/logistics/orders/${some.id}`)).text).not.toContain('/assign')
  })
})
