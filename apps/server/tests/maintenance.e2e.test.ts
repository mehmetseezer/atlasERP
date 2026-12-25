/** maintenance modülü (Modül Kitapçığı maintenance, MVP ve v1.1'den sayaç, iş merkezi, göstergeler). "kabul N" işaretli. */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Personel-Parola-1'
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

interface Doc {
  id: string
  version: number
  status: string
}
interface WorkOrder extends Doc {
  number: string
  type: string
  priority: string
  equipmentId: string
  planId: string | null
  dueOn: string | null
  sourceId: string | null
  technicianId: string | null
  description: string
  downtimeMinutes: number | null
  laborMinutes: number | null
  laborCost: string | null
  partsCost: string | null
}
interface Plan extends Doc {
  nextDueOn: string | null
  nextDueMeter: string | null
  lastDoneOn: string | null
}
interface Request extends Doc {
  priority: string
  workOrderId: string | null
}
interface Execution {
  checks: Array<{ id: string; question: string; result: string }>
  parts: Array<{ id: string; partName: string; plannedQty: string; issuedQty: string; value: string; transferNo: string }>
  labor: Array<{ id: string; cost: string }>
  followUp: { id: string } | null
}

describe('Bakım', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  let team: string
  /** Usta ekip üyesi, Şef ekip şefi, Oya ekip dışı bildiren, Dış ekip dışı teknisyen */
  const users: Record<string, string> = {}
  let next = 0

  const run = <T = WorkOrder>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`maintenance.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`maintenance.${name}.v1`, input, companyId, user)
  const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const db = <T>(sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare(sql).all(...args) as T[]
    file.close()
    return rows
  }
  const write = (sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile)
    file.prepare(sql).run(...args)
    file.close()
  }
  /** Bakımın olayı üretimin olayını doğurur; zincir bitene kadar teslim edilir. */
  const deliver = async () => {
    for (let i = 0; i < 4; i++) await harness.drainOutbox()
  }
  const notices = (user: string, kind: string) => db('SELECT link FROM core_notifications WHERE user_id = ? AND kind = ?', user, kind).length
  const equipment = (over: Record<string, unknown> = {}) => run<Doc>('create-equipment', { code: `EK-${++next}`, name: `Makine ${next}`, criticality: 'B', teamId: team, ...over })
  const statusOf = async (id: string) => (await ask<Doc>('get-equipment', { id })).status
  const order = (id: string, user?: string) => ask<WorkOrder>('get-work-order', { id }, user)
  const orders = async (equipmentId: string) => (await ask<WorkOrder[]>('list-work-orders')).filter((w) => w.equipmentId === equipmentId)
  const open = (equipmentId: string, over: Record<string, unknown> = {}, user?: string) => run('create-work-order', { subject: 'Rulman değişimi', equipmentId, type: 'corrective', priority: 'normal', ...over }, user)
  const act = async (name: string, id: string, over: Record<string, unknown> = {}, user?: string) => run(`${name}-work-order`, { id, version: (await order(id)).version, ...over }, user)
  const complete = (id: string, over: Record<string, unknown> = {}) => act('complete', id, { resolution: 'Değiştirildi', ...over })
  const execution = (id: string, user?: string) => ask<Execution>('get-work-order-execution', { id }, user)
  const plan = (equipmentId: string, over: Record<string, unknown> = {}) =>
    run<Plan>('create-plan', { name: 'Yağlama', equipmentId, basis: 'calendar', intervalCount: 30, intervalUnit: 'day', nextDueOn: day(5), priority: 'normal', lines: [], ...over })
  const getPlan = (id: string) => ask<Plan>('get-plan', { id })
  const runPlans = () => run<{ opened: string[] }>('run-plans', {})
  const settings = async (over: Record<string, unknown>) => run('update-settings', { ...(await ask<Record<string, unknown>>('get-settings')), ...over })
  const workcenter = (id: string) => q<Doc & { downReason: string }>('manufacturing.get-workcenter.v1', { id })
  const account = async (name: string, permissions: string[]) => {
    const role = await cmd('base.create-role.v1', { name: `Rol ${name}`, permissions })
    const user = await cmd('base.create-user.v1', { name, email: `${name}@acme.test`, password: PASSWORD })
    await cmd('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] })
    users[name] = user.id
  }
  const product = async (name: string) => {
    const p = await cmd<Doc & { variants: Array<{ id: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', taxGroupId })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const onHand = async (variantId: string) => Number((await q<{ onHand: string }>('stock.get-availability.v1', { variantId })).onHand)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'manufacturing', 'maintenance'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    warehouseId = (await cmd('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    const taxes = await q<Array<{ id: string; type: string; scope: string; isActive: boolean }>>('base.list-taxes.v1', {})
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase')!
    taxGroupId = (await cmd('product.create-tax-group.v1', { code: 'KDV', name: 'KDV', saleTaxIds: [vat.id], purchaseTaxIds: [vat.id] })).id
    const technician = ['workspace.read', 'equipment.read', 'meter.read', 'meter-reading.read', 'meter-reading.create', 'request.read', 'request.create', 'work-order.read', 'work-order.start', 'work-order.complete', 'work-order.execute'].map((x) => `maintenance.${x}`)
    await account('usta', [...technician, 'base.company.read', 'product.product.read', 'stock.move.read', 'stock.production.post'])
    await account('dis', technician)
    await account('sef', technician)
    await account('oya', ['maintenance.request.read', 'maintenance.request.create'])
    team = (await run<Doc>('create-team', { code: 'MEK', name: 'Mekanik', managerId: users.sef, active: true, lines: [{ userId: users.usta }] })).id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 1: takvim planı hedeften 7 gün önce tek iş emri açar; bitince hedef bitişten sayılır', async () => {
    const e = await equipment()
    const [far, near] = [await plan(e.id, { nextDueOn: day(8) }), await plan(e.id, { nextDueOn: day(7), lines: [{ partName: 'Gres', qty: '1' }] })]
    await runPlans()
    await runPlans()
    const [w, ...rest] = await orders(e.id)
    expect(rest).toEqual([])
    expect(w).toMatchObject({ planId: near.id, status: 'scheduled', type: 'preventive', dueOn: day(7) })
    expect((await execution(w!.id)).parts).toMatchObject([{ partName: 'Gres', plannedQty: '1', issuedQty: '0' }])
    await act('start', w!.id)
    expect(await statusOf(e.id)).toBe('in_maintenance')
    expect(await complete(w!.id)).toMatchObject({ status: 'done' })
    expect(await statusOf(e.id)).toBe('operational')
    expect(await getPlan(near.id)).toMatchObject({ lastDoneOn: day(), nextDueOn: day(30) })
    expect(await getPlan(far.id)).toMatchObject({ nextDueOn: day(8) })
  })

  it('plan tarihinden sayımda hedef takvimde kalır; iptal edilen iş emri o hedefi atlar', async () => {
    await settings({ dueBasis: 'plan' })
    const e = await equipment()
    const p = await plan(e.id, { nextDueOn: day(-3) })
    await runPlans()
    const first = (await orders(e.id))[0]!
    await act('start', first.id)
    await complete(first.id)
    expect((await getPlan(p.id)).nextDueOn).toBe(day(27))
    await settings({ dueBasis: 'completion' })
    const q2 = await plan(e.id, { nextDueOn: day(2) })
    await runPlans()
    await act('cancel', (await orders(e.id)).find((w) => w.planId === q2.id)!.id)
    expect((await getPlan(q2.id)).nextDueOn).toBe(day(32))
    expect((await runPlans()).opened).toEqual([])
  })

  it('kabul 2: sayaç eşiği aşılınca iş emri açılır, ikinci okumada yenisi açılmaz; sayaç değişince toplam sürer', async () => {
    const e = await equipment()
    const meter = await run<Doc>('create-meter', { equipmentId: e.id, name: 'Çalışma saati', unit: 'hour', active: true })
    const p = await plan(e.id, { basis: 'meter', meterId: meter.id, meterInterval: '500' })
    expect(p.nextDueMeter).toBe('500')
    const readMeter = (value: string, over: Record<string, unknown> = {}) => run<Doc & { totalAfter: string }>('create-meter-reading', { meterId: meter.id, readOn: day(), value, ...over }, users.usta)
    await readMeter('499')
    expect(await orders(e.id)).toEqual([])
    await readMeter('510')
    await readMeter('520')
    expect(await orders(e.id)).toHaveLength(1)
    await expect(readMeter('10')).rejects.toThrow()
    const swapped = await readMeter('10', { replaced: true })
    expect(swapped.totalAfter).toBe('530')
    const first = (await ask<Array<Doc & { value: string }>>('list-meter-readings')).find((r) => r.value === '510')!
    await expect(run('delete-meter-reading', { id: first.id })).rejects.toThrow(/son okuması/)
    await run('delete-meter-reading', { id: swapped.id })
    expect(await ask('get-meter', { id: meter.id })).toMatchObject({ currentValue: '520', totalValue: '520' })
    const w = (await orders(e.id))[0]!
    await act('start', w.id)
    await complete(w.id)
    expect((await getPlan(p.id)).nextDueMeter).toBe('1020')
  })

  it('kabul 3: iş emri başlayınca iş merkezi arızalı olur, döngüsel ikinci iş emri açılmaz; bitince çalışır', async () => {
    const wc = await cmd('manufacturing.create-workcenter.v1', { code: 'CNC', name: 'CNC', capacityHours: '8', efficiency: '100', costPerHour: '600' })
    const e = await equipment({ workcenterId: wc.id })
    const w = await open(e.id)
    await act('start', w.id, {}, users.usta)
    expect(await order(w.id)).toMatchObject({ technicianId: users.usta })
    await deliver()
    expect(await workcenter(wc.id)).toMatchObject({ status: 'down', downReason: expect.stringContaining(w.number) })
    await expect(run('up-equipment', { id: e.id, version: (await ask<Doc>('get-equipment', { id: e.id })).version })).rejects.toThrow(/sürüyor/)
    await complete(w.id)
    await deliver()
    expect((await workcenter(wc.id)).status).toBe('active')
    expect(await orders(e.id)).toHaveLength(1)

    // Üretim iş merkezini arızalı işaretler: bakım iş emri açılır, bitince iş merkezi yeniden çalışır.
    const now = await workcenter(wc.id)
    const { supplierId: _s, leadDays: _l, ...values } = now as never as Record<string, unknown>
    const edited = await cmd('manufacturing.update-workcenter.v1', { ...values, downReason: 'Mil kırıldı' })
    await cmd('manufacturing.down-workcenter.v1', { id: wc.id, version: edited.version })
    await deliver()
    expect(await orders(e.id)).toHaveLength(2)
    expect(await statusOf(e.id)).toBe('down')
    const second = (await orders(e.id)).find((x) => x.id !== w.id)!
    expect(second).toMatchObject({ type: 'corrective', status: 'scheduled' })
    await act('start', second.id)
    await complete(second.id)
    await deliver()
    expect((await workcenter(wc.id)).status).toBe('active')
    expect(await orders(e.id)).toHaveLength(2)
  }, 60_000)

  it('kabul 4: zorunlu madde boşken tamamlanamaz; sınır dışı ölçümden düzeltici iş emri açılır', async () => {
    const list = await run<Doc>('create-checklist', {
      code: 'HAFTA',
      name: 'Haftalık',
      active: true,
      lines: [
        { question: 'Koruyucu yerinde mi?', kind: 'yes_no', mandatory: true },
        { question: 'Yağ basıncı', kind: 'measure', mandatory: true, unit: 'bar', minValue: '2', maxValue: '6' },
        { question: 'Not', kind: 'note', mandatory: false },
      ],
    })
    const e = await equipment()
    const w = await open(e.id, { type: 'preventive', checklistId: list.id, stopsEquipment: false })
    const [guard, pressure] = (await execution(w.id)).checks
    const answer = (answers: unknown[], user?: string) => run('save-work-order-checks', { id: w.id, answers }, user)
    await expect(answer([{ checkId: guard!.id, answer: 'yes' }])).rejects.toThrow(/başlatın/)
    await act('start', w.id)
    expect(await statusOf(e.id)).toBe('operational')
    await answer([{ checkId: guard!.id, answer: 'yes' }], users.usta)
    await expect(complete(w.id)).rejects.toThrow(/1 zorunlu madde/)
    await expect(answer([{ checkId: pressure!.id, answer: 'çok' }])).rejects.toThrow()
    await answer([{ checkId: pressure!.id, answer: '7,5' }])
    expect((await execution(w.id)).checks.map((c) => c.result)).toEqual(['ok', 'failed', 'open'])
    await complete(w.id)
    const follow = await run('create-follow-up-work-order', { id: w.id })
    expect(follow).toMatchObject({ type: 'corrective', sourceId: w.id, description: expect.stringContaining('Yağ basıncı: 7.5 bar') })
    expect((await execution(w.id)).followUp).toMatchObject({ id: follow.id })
    await expect(run('create-follow-up-work-order', { id: w.id })).rejects.toThrow(/zaten/)
  })

  it('kabul 5: kullanılan 2 rulman stoktan düşer, maliyeti iş emrine yazılır; iade geri alır', async () => {
    const bearing = await product('Rulman')
    const t = await cmd('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: day(), lines: [{ variantId: bearing, qty: '10', unitCost: '45.5' }] })
    await cmd('stock.confirm-transfer.v1', { id: t.id })
    await cmd('stock.validate-transfer.v1', { id: t.id })
    await settings({ hourlyCost: '300' })
    const w = await open((await equipment()).id)
    const { partId } = await run<{ partId: string }>('add-work-order-part', { id: w.id, variantId: bearing, qty: '2' })
    await act('start', w.id)
    await run('issue-work-order-part', { id: w.id, partId, qty: '2', warehouseId }, users.usta)
    expect(await onHand(bearing)).toBe(8)
    expect((await execution(w.id)).parts).toMatchObject([{ issuedQty: '2', value: '91.00', transferNo: expect.stringMatching(/.+/) }])
    await expect(act('cancel', w.id)).rejects.toThrow(/iade/)
    await expect(run('issue-work-order-part', { id: w.id, partId, qty: '50', warehouseId })).rejects.toThrow()
    await run('return-work-order-part', { id: w.id, partId, qty: '1' })
    expect(await onHand(bearing)).toBe(9)
    const manual = await run<{ partId: string }>('add-work-order-part', { id: w.id, partName: 'Conta', qty: '1' })
    await run('issue-work-order-part', { id: w.id, partId: manual.partId, qty: '1', unitCost: '12,5' })
    await run('add-work-order-labor', { id: w.id, workedOn: day(), minutes: 90 }, users.usta)
    expect(await complete(w.id)).toMatchObject({ partsCost: '58.00', laborMinutes: 90, laborCost: '450.00' })
    await expect(run('add-work-order-labor', { id: w.id, workedOn: day(), minutes: 5 })).rejects.toThrow()
  })

  it('kritik ekipmanın bildirimi acildir; kabulde duruş bildirim anından sayılır, iptalde bildirim yeniden açılır', async () => {
    const e = await equipment({ criticality: 'A' })
    const r = await run<Request>('create-request', { equipmentId: e.id, description: 'Ses geliyor', equipmentStopped: true, priority: 'low', reportedById: users.oya }, users.oya)
    expect(r).toMatchObject({ priority: 'urgent', status: 'new' })
    expect(await statusOf(e.id)).toBe('operational')
    expect(notices(users.usta!, 'maintenance.request-created')).toBe(1)
    write('UPDATE maintenance_requests SET created_at = ? WHERE id = ?', new Date(Date.now() - 2 * 3_600_000).toISOString(), r.id)
    const accept = async () => run<Request>('accept-request', { id: r.id, version: (await ask<Request>('get-request', { id: r.id })).version })
    const first = await accept()
    expect(await statusOf(e.id)).toBe('down')
    expect(notices(users.sef!, 'maintenance.critical-equipment-down')).toBe(1)
    await act('cancel', first.workOrderId!)
    expect(await ask<Request>('get-request', { id: r.id })).toMatchObject({ status: 'new', workOrderId: null })
    expect(await statusOf(e.id)).toBe('down')
    const { workOrderId } = await accept()
    await act('start', workOrderId!)
    await expect(act('complete', workOrderId!)).rejects.toThrow()
    const done = await complete(workOrderId!)
    expect(done.downtimeMinutes).toBeGreaterThanOrEqual(120)
    expect(done.downtimeMinutes).toBeLessThan(125)
    expect(await statusOf(e.id)).toBe('operational')
    expect(notices(users.oya!, 'maintenance.request-done')).toBe(1)

    const [row] = (await ask<Array<{ equipmentId: string; failures: number; breakdownMinutes: number; mttr: number }>>('run-equipment-performance', { from: day(-1), to: day() })).filter((x) => x.equipmentId === e.id)
    expect(row).toMatchObject({ failures: 1, breakdownMinutes: done.downtimeMinutes, mttr: done.downtimeMinutes })
  })

  it('kayıt kuralı: teknisyen ekibinin ve atanmamış işleri görür, başkasınınkini görmez', async () => {
    const own = await open((await equipment()).id)
    const other = await open((await equipment({ teamId: undefined })).id, { technicianId: users.usta })
    expect((await order(own.id, users.usta)).id).toBe(own.id)
    expect((await order(own.id, users.sef)).id).toBe(own.id)
    await expect(order(own.id, users.dis)).rejects.toThrow(/bulunamadı/)
    await expect(order(other.id, users.dis)).rejects.toThrow(/bulunamadı/)
    await expect(execution(own.id, users.dis)).rejects.toThrow(/bulunamadı/)
    const r = await run<Request>('create-request', { equipmentId: own.equipmentId, description: 'Kaçak', priority: 'low', reportedById: users.oya }, users.oya)
    expect((await ask<Request>('get-request', { id: r.id }, users.usta)).id).toBe(r.id)
    await expect(ask('get-request', { id: r.id }, users.dis)).rejects.toThrow(/bulunamadı/)
  })

  it('durumun korunması: iki iş sürerken ekipman ilk biten işte çalışmaz; açık iş varken kullanımdan kalkmaz', async () => {
    const e = await equipment()
    const [a, b] = [await open(e.id), await open(e.id, { type: 'preventive' })]
    await act('start', a.id)
    await act('start', b.id)
    await complete(b.id)
    expect(await statusOf(e.id)).toBe('down')
    await expect(run('retire-equipment', { id: e.id, version: (await ask<Doc>('get-equipment', { id: e.id })).version })).rejects.toThrow(/açık/)
    await complete(a.id)
    expect(await statusOf(e.id)).toBe('operational')
    await run('retire-equipment', { id: e.id, version: (await ask<Doc>('get-equipment', { id: e.id })).version })
    await expect(open(e.id)).rejects.toThrow()
    await expect(act('verify', a.id)).rejects.toThrow(/ayar/)
    const [parent, child] = [await equipment(), await equipment()]
    const edit = async (id: string, parentId: string) => run('update-equipment', { ...(await ask<Record<string, unknown>>('get-equipment', { id })), typeId: undefined, parentId })
    await edit(child.id, parent.id)
    await expect(edit(parent.id, child.id)).rejects.toThrow()
  })

  it('ekranlar: iş emri baştan sona ekrandan yürür; hata aynı ekranda görünür', async () => {
    const checklistId = (await run<Doc>('create-checklist', { code: 'EKR', name: 'Haftalık', active: true, lines: [{ sequence: 1, question: 'Yağ seviyesi', kind: 'yes_no', mandatory: true }] })).id
    const e = await equipment()
    const w = await open(e.id, { checklistId, technicianId: users.usta })
    const url = `/maintenance/work-orders/${w.id}`
    const submit = async (path: string, body: Record<string, string>) => web.post(`${url}/${path}`, { version: String((await order(w.id)).version), ...body })

    expect((await submit('parts', { action: 'add', partName: 'Conta', qty: '2' })).status).toBe(303)
    expect((await submit('parts', { action: 'add', partName: '', qty: '2' })).status).toBe(422)
    expect((await submit('start', {})).status).toBe(303)
    const refused = await submit('complete', { resolution: 'Bitti' })
    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(refused.text).toContain('Yağ seviyesi')

    const state = await execution(w.id)
    expect((await submit('checks', { [`answer_${state.checks[0]!.id}`]: 'no', [`note_${state.checks[0]!.id}`]: 'Eksik' })).status).toBe(303)
    expect((await submit('parts', { action: 'issue', partId: state.parts[0]!.id, qty: '2', unitCost: '12.5' })).status).toBe(303)
    expect((await submit('labor', { userId: users.usta!, workedOn: day(), minutes: '90', note: '' })).status).toBe(303)
    const page = (await web.get(url)).text
    for (const text of ['Uygun değil', 'Conta', '25,00', '1 sa 30 dk', 'Bulgular için iş emri aç']) expect(page).toContain(text)
    expect(page).not.toContain('Doğrula')
    const history = await ask<Array<{ title: string }>>('get-work-order-timeline', { id: w.id })
    expect(history.map((h) => h.title)).toEqual(expect.arrayContaining(['Kontrol listesi dolduruldu', 'Parça kullanıldı', 'İşçilik eklendi']))
    const followed = await submit('follow-up', {})
    expect(followed.status).toBe(303)
    expect((await submit('complete', { resolution: 'Bitti' })).status).toBe(303)
    expect((await order(w.id)).status).toBe('done')
  })

  it('ekranlar: liste, rapor ve formlar açılır; kurulu olmayan modülün alanı görünmez', async () => {
    const e = await equipment({ name: 'Ekran presi' })
    const p = await plan(e.id, { nextDueOn: day(3) })
    const ran = await web.post('/maintenance/plans/run', {})
    expect(ran.status).toBe(303)
    expect((await web.get(ran.headers.get('location')!)).text).toMatch(/iş emri açıldı/)
    expect((await getPlan(p.id)).status).toBe('active')
    for (const path of ['workspace', 'equipment-list', 'plans', 'plans/new', `plans/${p.id}`, 'work-orders', 'work-orders/new', 'work-orders/board', 'work-orders/calendar', 'work-orders/export', 'requests', 'meters', 'meters/new', 'meter-readings', 'equipment-list/export', 'equipment-list/performance', 'equipment-list/performance/export', 'settings'])
      expect((await web.get(`/maintenance/${path}`)).status, path).toBe(200)
    const form = (await web.get(`/maintenance/equipment-list/${e.id}`)).text
    expect(form).toContain('İş merkezi')
    expect(form).not.toContain('Sabit kıymet')
    const request = (await web.get(`/maintenance/requests/new?equipmentId=${e.id}`)).text
    expect(request).toMatch(new RegExp(`${e.id}`))
    expect((await web.get('/maintenance/equipment-list/performance')).text).toContain('Ekran presi')
  })
})

describe('Bakım tek başına', () => {
  it('stok, üretim ve sabit kıymet kurulu değilken çalışır; parça adı ve maliyeti elle girilir', async () => {
    const harness = await startHttpApp({ installModules: ['base', 'maintenance'] })
    try {
      const { companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
      const web = harness.client()
      await web.login(ADMIN.email, ADMIN.password)
      await web.get('/')
      const run = <T>(name: string, input: unknown) => harness.dispatch<T>(`maintenance.${name}.v1`, input, companyId)
      const e = await run<Doc>('create-equipment', { code: 'EK-1', name: 'Forklift', criticality: 'B' })
      const w = await run<WorkOrder>('create-work-order', { subject: 'Akü', equipmentId: e.id, type: 'corrective', priority: 'normal' })
      await run('start-work-order', { id: w.id, version: w.version })
      expect((await web.post(`/maintenance/work-orders/${w.id}/parts`, { action: 'add', partName: 'Akü', qty: '1' })).status).toBe(303)
      const page = (await web.get(`/maintenance/work-orders/${w.id}`)).text
      expect(page).toContain('Birim maliyet')
      expect(page).not.toContain('Stok ürünü')
      expect((await web.get(`/maintenance/equipment-list/${e.id}`)).text).not.toContain('İş merkezi')
      expect((await web.get('/maintenance/plans/new')).text).not.toContain('Stok ürünü')
      await harness.drainOutbox()
    } finally {
      await harness.close()
    }
  }, 120_000)
})
