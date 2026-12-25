/** manufacturing v1.1: planlama tahtası (ADR-0018) ve atölye ekranı (ADR-0019). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CookieClient, startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Personel-Parola-1'
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
const plus = (days: number, from = TODAY) => new Date(Date.parse(`${from}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
/** Bugünden sonraki ilk pazartesi: testler çalışma haftasının gününe bağlı kalmaz */
const MONDAY = plus(((8 - new Date(`${TODAY}T00:00:00Z`).getUTCDay()) % 7) || 7)

interface Doc {
  id: string
  version: number
  status: string
}
interface Planned {
  workOrderId: string
  number: string
  version: number
  sequence: number
  workcenterId: string
  pinned: boolean
  movable: boolean
  days: Array<{ date: string; minutes: string }>
  warnings: string[]
}
interface Board {
  days: string[]
  operations: Planned[]
  undated: Doc[]
  holidaysKnown: boolean
  workcenters: Array<{ id: string; days: Array<{ date: string; load: string; capacity: string; over: boolean }> }>
}
interface Production {
  materials: Array<{ id: string; consumed: string }>
  operations: Array<{ id: string; sequence: number; status: string; workcenterId: string; operatorName: string; qtyDone: string }>
}

describe('Planlama tahtası ve atölye ekranı', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  const users: Record<string, string> = {}
  let next = 0

  const cmd = <T>(name: string, input: unknown, user?: string) => harness.dispatch<T>(name, input, companyId, user)
  const run = <T = Doc & { number: string }>(name: string, input: unknown, user?: string) => cmd<T>(`manufacturing.${name}.v1`, input, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`manufacturing.${name}.v1`, input, companyId, user)
  const product = async (name: string) => {
    const p = await cmd<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', taxGroupId, canBeManufactured: true })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const center = (over: Record<string, unknown> = {}) => run<Doc>('create-workcenter', { code: `IM-${++next}`, name: `Merkez ${next}`, capacityHours: '8', efficiency: '100', costPerHour: '600', ...over })
  const step = (sequence: number, name: string, workcenterId: string, runMinutes: string) => ({ sequence, name, workcenterId, setupMinutes: '0', runMinutes })
  /** Reçeteli ve rotalı mamul; her adet bir malzeme ister */
  const made = async (name: string, steps: unknown[]) => {
    const [variantId, part] = [await product(name), await product(`${name} malzemesi`)]
    const routing = await run<Doc>('create-routing', { code: `R-${++next}`, name, active: true, lines: steps })
    const bom = await run<Doc>('create-bom', { code: `BOM-${next}`, variantId, revision: '1', kind: 'normal', qty: '1', isDefault: true, routingId: routing.id, lines: [{ variantId: part, qty: '1', scrapPercent: '0' }] })
    await run('activate-bom', { id: bom.id, version: bom.version })
    return { variantId, part }
  }
  const receive = async (variantId: string, qty: string) => {
    const t = await cmd<{ id: string }>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: TODAY, lines: [{ variantId, qty, unitCost: '10' }] })
    await cmd('stock.confirm-transfer.v1', { id: t.id })
    await cmd('stock.validate-transfer.v1', { id: t.id })
  }
  const open = (variantId: string, qtyPlanned: string, over: Record<string, unknown> = {}) => run('create-work-order', { variantId, qtyPlanned, warehouseId, ...over })
  const board = (user?: string) => ask<Board>('get-planning-board', { from: MONDAY, days: 14 }, user)
  const placed = async (orderId: string) => (await board()).operations.filter((o) => o.workOrderId === orderId)
  const dates = (o: Planned | undefined) => o?.days.map((d) => d.date)
  const production = (id: string) => ask<Production>('get-work-order-production', { id })
  const account = async (name: string, permissions: string[]) => {
    const role = await cmd<{ id: string }>('base.create-role.v1', { name: `Rol ${name}`, permissions })
    const user = await cmd<{ id: string }>('base.create-user.v1', { name, email: `${name}@acme.test`, password: PASSWORD })
    await cmd('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] })
    users[name] = user.id
  }
  const signInMode = async (shopfloorSignIn: string) => run('update-settings', { ...(await ask<Record<string, unknown>>('get-settings')), shopfloorSignIn })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'hr', 'manufacturing'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    warehouseId = (await cmd<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    const taxes = await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>('base.list-taxes.v1', {}, companyId)
    const vat20 = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase' && t.rate.numerator * 5 === t.rate.denominator)!
    taxGroupId = (await cmd<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat20.id], purchaseTaxIds: [vat20.id] })).id
    const floor = ['base.company.read', 'product.product.read', 'stock.move.read', 'stock.order.request', 'stock.production.post', 'manufacturing.work-order.read', 'manufacturing.shopfloor.operate']
    await account('usta', floor)
    await account('izleyen', ['manufacturing.work-order.read'])
    web = new CookieClient(harness.baseUrl)
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 90_000)
  afterAll(async () => {
    await harness?.close()
  })

  describe('planlama tahtası', () => {
    it('operasyonları kapasiteye göre günlere yayar, taşınan operasyon sonrakini kaydırır', async () => {
      const [saw, press] = [await center(), await center()]
      const { variantId } = await made('Dolap', [step(1, 'Kesim', saw.id, '60'), step(2, 'Pres', press.id, '30')])
      // 12 saat kesim: 8 saatlik günde iki güne yayılır.
      const wo = await open(variantId, '12', { plannedStart: MONDAY, plannedEnd: plus(4, MONDAY) })
      const before = await placed(wo.id)
      expect(before[0]!.days).toEqual([{ date: MONDAY, minutes: '480.00' }, { date: plus(1, MONDAY), minutes: '240.00' }])
      // Sonraki operasyon aynı günün kalanında başlar.
      expect(dates(before[1])).toEqual([plus(1, MONDAY), plus(2, MONDAY)])

      const moved = await run<Doc>('schedule-operation', { workOrderId: wo.id, version: wo.version, sequence: 1, startDate: plus(2, MONDAY) })
      const after = await placed(wo.id)
      expect(after[0]).toMatchObject({ pinned: true, version: moved.version })
      expect(dates(after[0])).toEqual([plus(2, MONDAY), plus(3, MONDAY)])
      expect(dates(after[1])).toEqual([plus(3, MONDAY), plus(4, MONDAY)])
      // Hafta sonu atlanır, termin aşımı uyarılır.
      await run('schedule-operation', { workOrderId: wo.id, version: moved.version, sequence: 1, startDate: plus(4, MONDAY) })
      const late = await placed(wo.id)
      expect(dates(late[0])).toEqual([plus(4, MONDAY), plus(7, MONDAY)])
      expect(late[1]!.warnings).toContain('late')
    })

    it('aşırı yüklenen gün işaretlenir, tarihi olmayan iş emri ayrı listelenir', async () => {
      const one = await center()
      const { variantId } = await made('Raf', [step(1, 'Montaj', one.id, '60')])
      await open(variantId, '6', { plannedStart: MONDAY })
      await open(variantId, '6', { plannedStart: MONDAY })
      const loose = await open(variantId, '1')
      const b = await board()
      expect(b.workcenters.find((w) => w.id === one.id)!.days[0]).toEqual({ date: MONDAY, load: '720.00', capacity: '480.00', over: true })
      expect(b.undated.map((o) => o.id)).toContain(loose.id)
      expect(b.holidaysKnown).toBe(true)
    })

    it('arızalı iş merkezinin operasyonları tahtada uyarı alır (kabul 7)', async () => {
      const one = await center({ downReason: 'Motor arızası' })
      const { variantId } = await made('Sehpa', [step(1, 'Montaj', one.id, '10')])
      const wo = await open(variantId, '1', { plannedStart: MONDAY })
      expect((await placed(wo.id))[0]!.warnings).not.toContain('stopped')
      await run('down-workcenter', { id: one.id, version: one.version })
      expect((await placed(wo.id))[0]!.warnings).toContain('stopped')
    })

    it('tahtada seçilen iş merkezi serbest bırakınca uygulanır, başlayan operasyon taşınmaz', async () => {
      const [a, b] = [await center(), await center({ efficiency: '50' })]
      const { variantId, part } = await made('Kapı', [step(1, 'Zımpara', a.id, '10')])
      await receive(part, '10')
      const wo = await open(variantId, '10', { plannedStart: MONDAY })
      const moved = await run<Doc>('schedule-operation', { workOrderId: wo.id, version: wo.version, sequence: 1, startDate: MONDAY, workcenterId: b.id })
      expect((await placed(wo.id))[0]).toMatchObject({ workcenterId: b.id, days: [{ date: MONDAY, minutes: '200.00' }] })
      const released = await run<Doc>('release-work-order', { id: wo.id, version: moved.version })
      const op = (await production(wo.id)).operations[0]!
      expect(op.workcenterId).toBe(b.id)
      const back = await run<Doc>('schedule-operation', { workOrderId: wo.id, version: released.version, sequence: 1, workcenterId: a.id })
      expect((await production(wo.id)).operations[0]!.workcenterId).toBe(a.id)
      const started = await run<Doc>('start-operation', { id: wo.id, version: back.version, operationId: op.id })
      await expect(run('schedule-operation', { workOrderId: wo.id, version: started.version, sequence: 1, startDate: MONDAY })).rejects.toThrow(/başladı/)
    })

    it('resmî tatilde kapasite sıfırdır; izin yoksa tahta tatilsiz açılır', async () => {
      const one = await center()
      await cmd('hr.create-holiday.v1', { code: 'DENEME', name: 'Deneme tatili', date: plus(8, MONDAY) })
      const day = (b: Board) => b.workcenters.find((w) => w.id === one.id)!.days.find((d) => d.date === plus(8, MONDAY))!.capacity
      expect(day(await board())).toBe('0.00')
      const limited = await board(users.izleyen)
      expect(limited.holidaysKnown).toBe(false)
      expect(day(limited)).toBe('480.00')
      await expect(run('schedule-operation', { workOrderId: one.id, version: 1, sequence: 1 }, users.izleyen)).rejects.toThrow()
    })

    it('ekran açılır; kart taşınır, formdan planlanır, reddedilen taşıma nedenini söyler', async () => {
      const one = await center({ name: 'Boyahane' })
      const { variantId } = await made('Sehpa', [step(1, 'Boya', one.id, '10')])
      const wo = await open(variantId, '3', { plannedStart: MONDAY })
      const page = (await web.get(`/manufacturing/planning-board?from=${MONDAY}&days=7&plan=${wo.id}:1`)).text
      expect(page).toContain('Boyahane')
      expect(page).toContain(`data-item="${wo.id}:1:${wo.version}"`)
      expect(page).toContain('Başlangıç günü')
      const move = (item: string, date: string) =>
        web.request('POST', '/manufacturing/planning-board/move', { headers: { 'content-type': 'application/json', 'accept': 'application/json', 'x-csrf-token': web.csrfToken }, body: JSON.stringify({ item, row: one.id, date }) })
      expect((await move(`${wo.id}:1:${wo.version}`, plus(1, MONDAY))).status).toBe(200)
      expect(dates((await placed(wo.id))[0])).toEqual([plus(1, MONDAY)])
      const stale = await move(`${wo.id}:1:${wo.version}`, MONDAY)
      expect(stale.status).toBe(422)
      expect(JSON.parse(stale.text)).toMatchObject({ error: { message: expect.stringContaining('değiştirildi') } })
      const current = (await placed(wo.id))[0]!
      const form = await web.post(`/manufacturing/planning-board?from=${MONDAY}&days=7&plan=${wo.id}:1`, { item: `${wo.id}:1:${current.version}`, startDate: '', workcenterId: one.id, action: 'unpin' })
      expect(form.status).toBe(303)
      expect((await placed(wo.id))[0]).toMatchObject({ pinned: false })
    })
  })

  describe('atölye ekranı', () => {
    const operator = (code: string, badge: string) => run<Doc>('create-operator', { code, name: `Operatör ${code}`, badge })
    const released = async (name: string, qty = '4') => {
      const one = await center({ name: `${name} tezgâhı` })
      const { variantId, part } = await made(name, [step(1, 'Tornalama', one.id, '5'), step(2, 'Taşlama', one.id, '5')])
      await receive(part, qty)
      const wo = await open(variantId, qty)
      return { wo: await run<Doc & { number: string }>('release-work-order', { id: wo.id, version: wo.version }), one, part }
    }

    it('sırası gelen operasyonları listeler; operatör işlemde kaydedilir', async () => {
      const { wo, one } = await released('Mil')
      const jobs = await ask<{ jobs: Array<{ workOrderId: string; sequence: number; status: string }> }>('get-shopfloor', { workcenterId: one.id }, users.usta)
      expect(jobs.jobs).toMatchObject([{ workOrderId: wo.id, sequence: 1, status: 'ready' }])
      const person = await operator('S-1', 'KART-1')
      const op = (await production(wo.id)).operations[0]!
      const started = await run<Doc>('start-operation', { id: wo.id, version: wo.version, operationId: op.id, operatorId: person.id }, users.usta)
      await run('finish-operation', { id: wo.id, version: started.version, operationId: op.id }, users.usta)
      expect((await production(wo.id)).operations[0]).toMatchObject({ status: 'done', operatorName: 'Operatör S-1' })
    })

    it('okutulan kod kartı, iş emrini ve malzemeyi tanır; kart tek operatördedir', async () => {
      const { wo, part } = await released('Kasnak')
      const person = await operator('S-2', 'KART-2')
      const scan = (code: string, workOrderId?: string) => ask('resolve-shopfloor-scan', { code, ...(workOrderId ? { workOrderId } : {}) }, users.usta)
      expect(await scan('KART-2')).toMatchObject({ kind: 'operator', operator: { id: person.id } })
      expect(await scan(wo.number)).toEqual({ kind: 'work-order', workOrderId: wo.id })
      const { barcode } = await cmd<{ barcode: string }>('product.generate-internal-barcode.v1', { variantId: part })
      const material = (await production(wo.id)).materials[0]!.id
      expect(await scan(barcode, wo.id)).toEqual({ kind: 'material', materialId: material })
      expect(await scan('YOK')).toBeNull()
      await expect(operator('S-3', 'KART-2')).rejects.toThrow('Geçersiz girdi')
      await run('update-operator', { id: person.id, version: person.version, code: 'S-2', name: 'Operatör S-2', badge: 'KART-2', active: false })
      expect(await scan('KART-2')).toBeNull()
    })

    it('kartlı ekranda operatör tanınmadan iş görünmez; okutunca iş yapılır, çıkışta kilitlenir', async () => {
      await signInMode('badge')
      const { wo } = await released('Flanş')
      const person = await operator('S-4', 'KART-4')
      const locked = (await web.get('/manufacturing/shopfloor')).text
      expect(locked).toContain('Operatör kartını okutun')
      expect(locked).not.toContain(wo.number)
      expect((await web.get(`/manufacturing/shopfloor/${wo.id}`)).status).toBe(303)
      const op = (await production(wo.id)).operations[0]!
      const refused = await web.post(`/manufacturing/shopfloor/${wo.id}/operation`, { version: String(wo.version), operationId: op.id, action: 'start', operatorId: person.id })
      expect(refused.headers.get('location')).not.toContain('saved')
      expect((await production(wo.id)).operations[0]!.status).toBe('ready')

      const signed = (await web.post('/manufacturing/shopfloor/scan', { code: 'KART-4', order: '' })).headers.get('location')!
      expect(signed).toContain(`operator=${person.id}`)
      expect((await web.get(signed)).text).toContain(wo.number)
      const opened = (await web.post(`/manufacturing/shopfloor/scan?operator=${person.id}`, { code: wo.number, order: '' })).headers.get('location')!
      expect((await web.get(opened)).text).toContain('Tornalama')
      const act = (name: string, body: Record<string, string>) => web.post(`/manufacturing/shopfloor/${wo.id}/${name}?operator=${person.id}`, body)
      expect((await act('operation', { version: String(wo.version), operationId: op.id, action: 'start' })).status).toBe(303)
      expect((await production(wo.id)).operations[0]).toMatchObject({ status: 'in_progress', operatorName: 'Operatör S-4' })
      // Hata aynı ekranda, açıklamasıyla görünür.
      const version = (await ask<Doc>('get-work-order', { id: wo.id })).version
      const failed = await act('operation', { version: String(version), operationId: op.id, action: 'finish', qtyDone: '99', qtyScrap: '0' })
      expect(failed.status).toBe(422)
      expect(failed.text).toContain('en çok 4 olabilir')
      // Bütün miktarın bildirilmesi iş emrini kapatır ve listeye döner.
      const done = await act('report-output', { version: String(version), qty: '4', scrap: '0' })
      expect(done.headers.get('location')).toMatch(/\/manufacturing\/shopfloor\?operator=/)
      expect((await ask<Doc>('get-work-order', { id: wo.id })).status).toBe('done')
      await signInMode('user')
    })
  })
})
