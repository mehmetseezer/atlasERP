/** quality modülü (Modül Kitapçığı 28: MVP ve v1.1'den proses/çıkış kontrolü, AQL, tedarikçi puanı, kalibrasyon). "kabul N" işaretli. */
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
interface Inspection extends Doc {
  number: string
  planId: string
  trigger: string
  lotNo: string
  serials: string
  held: boolean
  qtyReceived: string
  qtyAccepted: string | null
  qtyRejected: string | null
  sampleSize: number
  acceptNumber: number
  inspectorId: string | null
}
interface Ncr extends Doc {
  number: string
  inspectionId: string | null
  qty: string | null
  held: boolean
  severity: string
  serials: string
  sourceType: string
  cost: string | null
  capaId: string | null
}
interface Sheet {
  characteristics: Array<{ id: string; name: string; kind: string }>
  samples: Array<{ no: number; cells: Array<{ value: string; passed: boolean } | null> }>
  pages: number
  missing: number
  defects: number
  criticalDefects: number
}
interface Transfer extends Doc {
  number: string
  toLocationPath: string
  lines: Array<{ id: string; toLocationId: string; qtyDemand: string }>
}

const PASS_FAIL = { name: 'Görünüm', kind: 'pass_fail' }

describe('Kalite', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  let supplier: string
  let next = 0
  const users: Record<string, string> = {}

  const run = <T = Inspection>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`quality.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`quality.${name}.v1`, input, companyId, user)
  const cmd = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(name, input, companyId, user)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const db = <T>(sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare(sql).all(...args) as T[]
    file.close()
    return rows
  }
  const deliver = async () => {
    for (let i = 0; i < 3; i++) await harness.drainOutbox()
  }
  const events = (name: string) => db<{ payload: string }>('SELECT payload FROM core_outbox WHERE event_name = ? ORDER BY rowid', name).map((r) => JSON.parse(r.payload) as Record<string, string>)
  const account = async (name: string, permissions: string[]) => {
    const role = await cmd('base.create-role.v1', { name: `Rol ${name}`, permissions })
    const user = await cmd('base.create-user.v1', { name, email: `${name}@acme.test`, password: PASSWORD })
    await cmd('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] })
    users[name] = user.id
  }
  const product = async (over: Record<string, unknown> = {}) => {
    const p = await cmd<Doc & { variants: Array<{ id: string }> }>('product.create-product.v1', { name: `Parça ${++next}`, type: 'stockable', uomCode: 'C62', taxGroupId, ...over })
    await cmd('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return { id: p.id, variantId: p.variants[0]!.id }
  }
  const plan = (over: Record<string, unknown> = {}) => run<Doc & { code: string }>('create-plan', { code: `KP-${++next}`, name: `Plan ${next}`, trigger: 'receipt', sampling: 'all', lines: [PASS_FAIL], ...over })
  const receive = async (variantId: string, qty: string, over: { line?: Record<string, unknown>; lots?: Array<{ code: string; qty: string }>; partnerId?: string; user?: string } = {}) => {
    const t = await cmd<Transfer>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: day(), partnerId: over.partnerId ?? supplier, lines: [{ variantId, qty, unitCost: '10', ...over.line }] }, over.user)
    await cmd('stock.confirm-transfer.v1', { id: t.id }, over.user)
    await cmd('stock.validate-transfer.v1', { id: t.id, ...(over.lots ? { lines: [{ lineId: t.lines[0]!.id, qtyDone: qty, lots: over.lots }] } : {}) }, over.user)
    await deliver()
    return t
  }
  const inspections = (sourceId: string) => ask<Inspection[]>('get-inspection-status-by-source', { sourceType: 'stock.transfer', sourceId })
  const inspection = (id: string) => ask<Inspection>('get-inspection', { id })
  const sheet = (id: string, page = 1) => ask<Sheet>('get-inspection-sheet', { id, page })
  const act = async (name: string, id: string, over: Record<string, unknown> = {}, user?: string) => run(`${name}-inspection`, { id, version: (await inspection(id)).version, ...over }, user)
  /** Başlatır, `bad` numuneleri uygun değil, kalanları uygun işaretler */
  const measure = async (id: string, bad: number[] = [], user?: string) => {
    await act('start', id, {}, user)
    const [c] = (await sheet(id)).characteristics
    if (bad.length) await run('save-inspection-results', { id, results: bad.map((sampleNo) => ({ characteristicId: c!.id, sampleNo, value: 'no' })) }, user)
    await run('fill-inspection-results', { id }, user)
  }
  const ncrOf = async (inspectionId: string) => (await ask<Ncr[]>('list-ncrs')).find((n) => n.inspectionId === inspectionId)
  const ncrStep = async (name: string, id: string, over: Record<string, unknown> = {}) => run<Ncr>(`${name}-ncr`, { id, version: (await ask<Ncr>('get-ncr', { id })).version, ...over })
  const stock = async (variantId: string) => {
    const a = await q<{ onHand: string; available: string }>('stock.get-availability.v1', { variantId })
    return { onHand: Number(a.onHand), available: Number(a.available) }
  }
  const delivery = async (variantId: string, qty: string) => {
    const t = await cmd<Transfer>('stock.create-transfer.v1', { type: 'delivery', warehouseId, scheduledDate: day(), lines: [{ variantId, qty }] })
    await cmd('stock.confirm-transfer.v1', { id: t.id })
    return t
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'manufacturing', 'quality'] })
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
    supplier = (await cmd('contacts.create-partner.v1', { kind: 'company', countryCode: 'DE', foreignTaxId: 'DE111', roles: ['supplier'], name: 'Tedarik A.Ş.' })).id
    const stockRead = ['base.company.read', 'product.product.read', 'stock.move.read', 'stock.transfer.read']
    await account('depo', [...stockRead, 'stock.transfer.create', 'stock.transfer.confirm', 'stock.transfer.validate'])
    const inspector = ['read', 'update', 'start', 'accept', 'reject'].map((x) => `quality.inspection.${x}`)
    await account('kontrol', [...inspector, ...stockRead, 'stock.quarantine.post'])
    await account('izinsiz', [...inspector, ...stockRead])
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 1: planı olan ürünün mal kabulü karantinaya girer ve muayene açılır; depocunun kalite izni gerekmez', async () => {
    const p = await product()
    const kp = await plan({ productId: p.id, inspectorId: users.kontrol })
    const t = await receive(p.variantId, '20', { user: users.depo! })
    expect(await stock(p.variantId)).toEqual({ onHand: 20, available: 0 })
    const [i, ...rest] = await inspections(t.id)
    expect(rest).toEqual([])
    expect(await inspection(i!.id)).toMatchObject({ planId: kp.id, trigger: 'receipt', held: true, status: 'pending', qtyReceived: '20', sampleSize: 20, inspectorId: users.kontrol })
    expect(db('SELECT 1 FROM core_notifications WHERE user_id = ? AND kind = ?', users.kontrol, 'quality.inspection-waiting')).toHaveLength(1)
    await expect(act('cancel', i!.id)).rejects.toThrow('karantinada')

    const free = await product()
    const u = await receive(free.variantId, '5')
    expect(await inspections(u.id)).toEqual([])
    expect(await stock(free.variantId)).toEqual({ onHand: 5, available: 5 })
  })

  it('kabul 2: 100 adetlik partide 95 kabul 5 ret; 95 serbest kalır, 5 adet için uygunsuzluk açılır', async () => {
    const p = await product()
    await plan({ productId: p.id, rejectNotifyId: users.depo })
    const t = await receive(p.variantId, '100')
    const id = (await inspections(t.id))[0]!.id
    await measure(id, [1, 2, 3, 4, 5], users.kontrol)
    await expect(act('accept', id)).rejects.toThrow('kabul sayısı 0')
    await expect(act('reject', id, { qtyRejected: '101' })).rejects.toThrow('en çok 100')
    expect(await act('reject', id, { qtyRejected: '5' }, users.kontrol)).toMatchObject({ status: 'failed', qtyAccepted: '95', qtyRejected: '5', held: false })
    expect(await stock(p.variantId)).toEqual({ onHand: 100, available: 95 })
    const ncr = (await ncrOf(id))!
    expect(ncr).toMatchObject({ qty: '5', held: true, sourceType: 'supplier', severity: 'major', status: 'open' })
    expect(db('SELECT 1 FROM core_notifications WHERE user_id = ? AND kind = ?', users.depo, 'quality.ncr-assigned')).toHaveLength(1)

    await ncrStep('review', ncr.id)
    expect(await ncrStep('disposition', ncr.id, { disposition: 'scrap' })).toMatchObject({ held: false, cost: '50.00' })
    expect(await stock(p.variantId)).toEqual({ onHand: 95, available: 95 })
    await deliver()
    expect(events('stock.valuation-posted.v1').at(-1)).toMatchObject({ transferId: null, entries: [{ value: '-50.00', accountRole: 'scrap' }] })
  })

  it('kabul 3: kritik özellikte tek ret partinin tamamını reddettirir; ayar kapalıyken kısmi ret yapılabilir', async () => {
    const p = await product()
    await plan({ productId: p.id, lines: [{ ...PASS_FAIL, critical: true }] })
    const first = (await inspections((await receive(p.variantId, '10')).id))[0]!.id
    await measure(first, [4])
    await expect(act('accept', first)).rejects.toThrow('tamamı reddedilmeli')
    await expect(act('deviate', first, { decisionNote: 'Acil' })).rejects.toThrow('tamamı reddedilmeli')
    await expect(act('reject', first, { qtyRejected: '1' })).rejects.toThrow('tamamı (10)')
    expect(await act('reject', first, { qtyRejected: '10' })).toMatchObject({ qtyAccepted: '0', qtyRejected: '10' })
    expect(await stock(p.variantId)).toEqual({ onHand: 10, available: 0 })
    expect(await ncrOf(first)).toMatchObject({ severity: 'critical', qty: '10' })

    const settings = await ask<Record<string, unknown>>('get-settings')
    await run('update-settings', { ...settings, criticalRejectsAll: false })
    const second = (await inspections((await receive(p.variantId, '10')).id))[0]!.id
    await measure(second, [4])
    expect(await act('reject', second, { qtyRejected: '1' })).toMatchObject({ qtyAccepted: '9' })
    await run('update-settings', { ...(await ask<Record<string, unknown>>('get-settings')), criticalRejectsAll: true })
  })

  it('kabul 4: sevkiyatı bekleten planda muayene geçmeden transfer tamamlanamaz', async () => {
    const p = await product()
    await receive(p.variantId, '10')
    await plan({ productId: p.id, trigger: 'delivery', blocksShipment: true })
    const t = await delivery(p.variantId, '10')
    // Olay işlenmeden de sevk durur.
    await expect(cmd('stock.validate-transfer.v1', { id: t.id })).rejects.toThrow('Çıkış kontrolü bekleniyor')
    await deliver()
    const i = (await inspections(t.id))[0]!
    await expect(cmd('stock.validate-transfer.v1', { id: t.id })).rejects.toThrow(i.number)
    await expect(act('cancel', i.id)).rejects.toThrow('sevkiyatı bekletiyor')
    await measure(i.id, [1])
    await act('reject', i.id, { qtyRejected: '1' })
    await expect(cmd('stock.validate-transfer.v1', { id: t.id })).rejects.toThrow('kabul edilenden fazlası')
    const { lines } = await q<Transfer>('stock.get-transfer.v1', { id: t.id })
    await cmd('stock.validate-transfer.v1', { id: t.id, lines: [{ lineId: lines[0]!.id, qtyDone: '9' }] })
    expect((await stock(p.variantId)).onHand).toBe(1)
  })

  it('kabul 5: etkinlik doğrulaması etkisizse DÖF aksiyon aşamasına döner', async () => {
    type Capa = Doc & { effective: string | null; checkOn: string | null; checkNote: string }
    const n = await run<Ncr>('create-ncr', { subject: 'Çizik yüzey', sourceType: 'customer', severity: 'minor', responsibleId: users.kontrol })
    const { capaId } = await run<{ capaId: string }>('open-ncr-capa', { id: n.id })
    expect((await ask<Ncr>('get-ncr', { id: n.id })).capaId).toBe(capaId)
    await expect(run('open-ncr-capa', { id: n.id })).rejects.toThrow('zaten var')
    const get = () => ask<Capa>('get-capa', { id: capaId })
    const step = async (name: string, over: Record<string, unknown> = {}) => run<Capa>(`${name}-capa`, { id: capaId, version: (await get()).version, ...over })
    await step('analyze')
    await expect(step('act')).rejects.toThrow('Kök neden')
    const { subject, type, ownerId, problem, analysisMethod, version } = (await get()) as Capa & Record<string, unknown>
    await run('update-capa', { id: capaId, version, subject, type, ownerId, problem, analysisMethod, rootCause: 'Taşıma kasası' })
    await step('act')
    await expect(step('verify')).rejects.toThrow('en az bir aksiyon')
    const a = await run<Doc>('create-capa-action', { subject: 'Kasaya köpük', capaId, ownerId, dueOn: day(5) })
    await expect(step('verify')).rejects.toThrow('1 aksiyon tamamlanmadı')
    expect(await run('complete-capa-action', { id: a.id, version: a.version, evidence: 'Fotoğraf' })).toMatchObject({ doneOn: day() })
    expect(await step('verify')).toMatchObject({ status: 'verification', checkOn: day(30) })
    await expect(run('create-capa-action', { subject: 'Ek', capaId, ownerId, dueOn: day(5) })).rejects.toThrow('doğrulama aşamasında')
    expect(await step('reopen', { checkNote: 'Çizik sürüyor' })).toMatchObject({ status: 'action', effective: 'no', checkNote: 'Çizik sürüyor' })
    expect(await step('verify')).toMatchObject({ effective: null })
    expect(await step('close', { checkNote: 'Şikâyet yok' })).toMatchObject({ status: 'closed', effective: 'yes', closedOn: day() })
  })

  it('kural 1: ürün + tedarikçi, ürün, kategori + tedarikçi, üst kategori sırasıyla eşleşir; aynı kapsamda ikinci plan açılmaz', async () => {
    const parent = await cmd('product.create-category.v1', { code: `UST${++next}`, name: 'Metal' })
    const child = await cmd('product.create-category.v1', { code: `ALT${++next}`, name: 'Vida', parentId: parent.id })
    const p = await product({ categoryId: child.id })
    const planOf = async () => (await inspection((await inspections((await receive(p.variantId, '1')).id))[0]!.id)).planId
    const order = [{ categoryId: parent.id }, { categoryId: child.id }, { categoryId: parent.id, supplierId: supplier }, { productId: p.id }, { productId: p.id, supplierId: supplier }]
    for (const scope of order) {
      const kp = await plan(scope)
      expect(await planOf()).toBe(kp.id)
    }
    await expect(plan({ productId: p.id })).rejects.toThrow('etkin bir plan zaten var')
    await expect(plan({})).rejects.toThrow()
  })

  it('kural 3: lot takipli üründe her lot, seri takiplide satır tek muayenedir; reddedilen seri karantinada kalır', async () => {
    const lot = await product({ tracking: 'lot' })
    await plan({ productId: lot.id })
    const byLot = await inspections((await receive(lot.variantId, '30', { lots: [{ code: 'L1', qty: '10' }, { code: 'L2', qty: '20' }] })).id)
    expect(byLot.map((i) => [i.lotNo, i.qtyReceived])).toEqual([['L1', '10'], ['L2', '20']])
    await measure(byLot[1]!.id)
    await act('accept', byLot[1]!.id)
    expect(await stock(lot.variantId)).toEqual({ onHand: 30, available: 20 })

    const serial = await product({ tracking: 'serial' })
    await plan({ productId: serial.id })
    const [one, ...rest] = await inspections((await receive(serial.variantId, '3', { lots: ['S1', 'S2', 'S3'].map((code) => ({ code, qty: '1' })) })).id)
    expect(rest).toEqual([])
    await measure(one!.id, [2])
    await expect(act('reject', one!.id, { qtyRejected: '1' })).rejects.toThrow('seri numarası sayısı')
    await expect(act('reject', one!.id, { qtyRejected: '1', rejectedSerials: 'S9' })).rejects.toThrow('S9')
    await act('reject', one!.id, { qtyRejected: '1', rejectedSerials: 'S2' })
    const ncr = (await ncrOf(one!.id))!
    expect(ncr.serials).toBe('S2')
    const held = () => db<{ code: string }>("SELECT l.code FROM stock_quants q JOIN stock_lots l ON l.id = q.lot_id JOIN stock_locations p ON p.id = q.location_id WHERE p.usage = 'quarantine' AND q.variant_id = ?", serial.variantId).map((r) => r.code)
    expect(held()).toEqual(['S2'])
    await ncrStep('review', ncr.id)
    await expect(ncrStep('disposition', ncr.id, { disposition: 'use_as_is' })).rejects.toThrow()
    await ncrStep('disposition', ncr.id, { disposition: 'use_as_is', dispositionNote: 'Müşteri onayladı' })
    expect(held()).toEqual([])
  })

  it('kural 4: AQL tablosu numune ve kabul sayısını verir; kabul sayısına kadar hatalı numuneyle parti geçer', async () => {
    expect(await run<{ added: number }>('load-standard-aql-tables', {})).toEqual({ added: 3 })
    expect(await run<{ added: number }>('load-standard-aql-tables', {})).toEqual({ added: 0 })
    const table = (await ask<Array<Doc & { code: string }>>('list-aql-tables')).find((t) => t.code === 'AQL-25')!
    const p = await product()
    await plan({ productId: p.id, sampling: 'aql', aqlTableId: table.id })
    const id = (await inspections((await receive(p.variantId, '400')).id))[0]!.id
    expect(await inspection(id)).toMatchObject({ sampleSize: 50, acceptNumber: 3 })
    await measure(id, [1, 2, 30])
    expect(await sheet(id, 2)).toMatchObject({ pages: 2, missing: 0, defects: 3 })
    expect(await act('accept', id)).toMatchObject({ status: 'passed', qtyAccepted: '400' })
  })

  it('ölçüm limitlere göre değerlendirilir; eksik ölçümle karar verilmez, plan değişse de muayene değişmez', async () => {
    const p = await product()
    const kp = await plan({
      productId: p.id,
      sampling: 'fixed',
      sampleValue: '2',
      lines: [{ name: 'Çap', kind: 'measure', unit: 'mm', nominal: '10', lowerLimit: '9,95', upperLimit: '10.05' }, { name: 'Renk', kind: 'select', choices: 'Mavi, Yeşil, Gri', accepted: 'Mavi, Gri' }],
    })
    const id = (await inspections((await receive(p.variantId, '50')).id))[0]!.id
    const [cap, color] = (await sheet(id)).characteristics
    const save = (results: unknown[], over = {}) => run<{ saved: number }>('save-inspection-results', { id, results, ...over })
    await expect(save([{ characteristicId: cap!.id, sampleNo: 1, value: '10' }])).rejects.toThrow('başlatın')
    await act('start', id)
    await expect(save([{ characteristicId: cap!.id, sampleNo: 1, value: 'on' }])).rejects.toThrow()
    await expect(save([{ characteristicId: cap!.id, sampleNo: 3, value: '10' }])).rejects.toThrow()
    await save([{ characteristicId: cap!.id, sampleNo: 1, value: '10,05' }, { characteristicId: cap!.id, sampleNo: 2, value: '10.0501' }, { characteristicId: color!.id, sampleNo: 1, value: 'Gri' }])
    expect(await sheet(id)).toMatchObject({ missing: 1, defects: 1, samples: [{ cells: [{ value: '10.05', passed: true }, { passed: true }] }, { cells: [{ passed: false }, null] }] })
    await expect(act('accept', id)).rejects.toThrow('1 ölçüm girilmemiş')
    const saved = await ask<Record<string, unknown>>('get-plan', { id: kp.id })
    const { id: _i, version, createdAt: _c, updatedAt: _u, ...values } = saved
    await run('update-plan', { ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)), id: kp.id, version, lines: [PASS_FAIL] })
    expect((await sheet(id)).characteristics.map((c) => c.name)).toEqual(['Çap', 'Renk'])
    await save([{ characteristicId: color!.id, sampleNo: 2, value: 'Mavi' }])
    expect(await act('deviate', id, { decisionNote: 'Montaja engel değil' })).toMatchObject({ status: 'conditional', qtyAccepted: '50' })
    await deliver()
    expect(events('quality.inspection-passed.v1').at(-1)).toMatchObject({ inspectionId: id })

    await expect(plan({ productId: (await product()).id, lines: [{ name: 'Boy', kind: 'measure' }] })).rejects.toThrow('alt ya da üst limit')
  })

  it('Cpk: karara bağlanan muayenelerin ölçümlerinden ürün ve özellik başına hesaplanır', async () => {
    const p = await product({ name: 'Yeterlilik parçası' })
    await plan({ productId: p.id, sampling: 'fixed', sampleValue: '3', lines: [{ name: 'Boy', kind: 'measure', unit: 'mm', nominal: '12', lowerLimit: '6', upperLimit: '18' }, PASS_FAIL] })
    const id = (await inspections((await receive(p.variantId, '50')).id))[0]!.id
    await act('start', id)
    const boy = (await sheet(id)).characteristics[0]!
    await run('save-inspection-results', { id, results: ['9', '10', '11'].map((value, i) => ({ characteristicId: boy.id, sampleNo: i + 1, value })) })
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
    const report = () => ask<Array<Record<string, unknown>>>('run-capability', { from: today, to: today, variantId: p.variantId })
    expect(await report()).toEqual([])
    await run('fill-inspection-results', { id })
    await act('accept', id)
    expect(await report()).toEqual([expect.objectContaining({ characteristic: 'Boy', count: 3, inspections: 1, mean: '10', deviation: '1', cp: '2.00', cpk: '1.33', ppk: '1.33', outside: 0 })])
    const page = await web.get(`/quality/inspections/reports/capability?variantId=${p.variantId}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('1,33')
    expect(page.text).not.toContain('@!component')
    expect((await web.get('/quality/inspections/reports/capability/export')).text).toContain('Boy')
  })

  it('kural 9: kalibrasyonu geçmiş ya da yapılmamış alet seçilemez', async () => {
    const tool = (over: Record<string, unknown>) => run<Doc & { nextDueOn: string | null }>('create-instrument', { code: `AL-${++next}`, name: 'Kumpas', intervalDays: 365, ...over })
    const [good, late, never] = [await tool({ calibratedOn: day(-10) }), await tool({ calibratedOn: day(-400) }), await tool({})]
    expect(good.nextDueOn).toBe(day(355))
    const p = await product()
    const kp = await plan({ productId: p.id, trigger: 'manual' })
    const i = await run('create-inspection', { planId: kp.id, variantId: p.variantId, qtyReceived: '1' })
    await act('start', i.id)
    const characteristicId = (await sheet(i.id)).characteristics[0]!.id
    const choose = (instrumentId: string) => run('save-inspection-results', { id: i.id, results: [], instruments: [{ characteristicId, instrumentId }] })
    await expect(choose(late.id)).rejects.toThrow()
    await expect(choose(never.id)).rejects.toThrow()
    await choose(good.id)
    expect((await sheet(i.id)).characteristics[0]).toMatchObject({ instrumentId: good.id })
  })

  it('kural 5: kalite kontrollü operasyon muayene açar; ret yalnızca kayıttır, uygunsuzluk üretimden gelir', async () => {
    const p = await product()
    await plan({ productId: p.id, trigger: 'operation' })
    const payload = { workOrderId: 'wo-1', number: 'IE-1', operationId: 'op-1', sequence: 10, workcenterId: 'wc-1', variantId: p.variantId, qtyDone: '4', qtyScrap: '0' }
    const open = (sourceId: string) => ask<Inspection[]>('get-inspection-status-by-source', { sourceType: 'manufacturing.work-order', sourceId })
    await harness.deliverEvent('manufacturing.operation-done.v1', { ...payload, workOrderId: 'wo-2' }, companyId, 'op-olay-2')
    await harness.deliverEvent('manufacturing.operation-done.v1', { ...payload, qualityCheck: true }, companyId, 'op-olay-1')
    expect(await open('wo-2')).toEqual([])
    const [i] = await open('wo-1')
    await measure(i!.id, [1])
    await act('reject', i!.id, { qtyRejected: '1' })
    expect(await ncrOf(i!.id)).toMatchObject({ sourceType: 'production', held: false, qty: '1' })
  })

  it('kural 8: tedarikçinin aylık red oranı her giriş kararında güncel toplamla yayımlanır', async () => {
    const partnerId = (await cmd('contacts.create-partner.v1', { kind: 'company', countryCode: 'DE', foreignTaxId: 'DE222', roles: ['supplier'], name: 'Ölçülen Ltd.' })).id
    const p = await product()
    await plan({ productId: p.id })
    for (const bad of [[], [1, 2]]) {
      const id = (await inspections((await receive(p.variantId, '10', { partnerId })).id))[0]!.id
      await measure(id, bad)
      await (bad.length ? act('reject', id, { qtyRejected: '2' }) : act('accept', id))
    }
    expect(events('quality.supplier-score-updated.v1').filter((e) => e.supplierId === partnerId)).toEqual([
      { supplierId: partnerId, period: day().slice(0, 7), qtyInspected: '10', qtyRejected: '0' },
      { supplierId: partnerId, period: day().slice(0, 7), qtyInspected: '20', qtyRejected: '2' },
    ])
  })

  it('karantina: seçilen hedefe kabul edilen mal sonradan karantinaya alınır; karantina izni olmayan karar veremez; yeniden işleme kapanışta serbest kalır', async () => {
    const p = await product()
    await plan({ productId: p.id })
    const main = (await q<Array<{ id: string; path: string; usage: string; warehouseId: string | null }>>('stock.list-locations.v1', {})).find((l) => l.warehouseId === warehouseId && l.usage === 'internal')!
    const t = await receive(p.variantId, '8', { line: { toLocationId: main.id } })
    const id = (await inspections(t.id))[0]!.id
    expect(await inspection(id)).toMatchObject({ held: false })
    await expect(run('hold-inspection', { id }, users.izinsiz)).rejects.toThrow('stock.quarantine.post')
    expect(await run('hold-inspection', { id })).toMatchObject({ held: true })
    expect(await stock(p.variantId)).toEqual({ onHand: 8, available: 0 })
    await measure(id, [1])
    await expect(act('reject', id, { qtyRejected: '8' }, users.izinsiz)).resolves.toMatchObject({ qtyAccepted: '0' })
    const ncr = (await ncrOf(id))!
    await expect(run('update-ncr', { id: ncr.id, version: ncr.version, subject: 'Başka', sourceType: 'supplier', severity: 'major', qty: '1' })).rejects.toThrow()
    await ncrStep('review', ncr.id)
    expect(await ncrStep('disposition', ncr.id, { disposition: 'rework' })).toMatchObject({ held: true })
    expect(await stock(p.variantId)).toEqual({ onHand: 8, available: 0 })
    expect(await ncrStep('close', ncr.id, { cost: '120' })).toMatchObject({ held: false, cost: '120' })
    expect(await stock(p.variantId)).toEqual({ onHand: 8, available: 8 })
  })

  it('ekran: muayeneci ölçüm girer, limit dışı değer görünür, ret uygunsuzluk açar; uygunsuzluktan DÖF başlatılır', async () => {
    const p = await product({ name: 'Ekran parçası' })
    await plan({ productId: p.id, lines: [PASS_FAIL, { name: 'Çap', kind: 'measure', unit: 'mm', nominal: '10', lowerLimit: '9.9', upperLimit: '10.1' }], sampling: 'fixed', sampleValue: '2' })
    const t = await receive(p.variantId, '6')
    const id = (await inspections(t.id))[0]!.id
    const url = `/quality/inspections/${id}`
    const submit = async (path: string, body: Record<string, string>) => web.post(`${url}${path}`, { version: String((await inspection(id)).version), ...body })
    expect((await web.get(url)).text).toContain('Ölçüm girmek için muayeneyi başlatın')
    expect((await submit('/start', {})).status).toBe(303)
    const [look, size] = (await sheet(id)).characteristics
    const page = (await web.get(url)).text
    expect(page).toContain('9,9 - 10,1 mm (hedef 10)')
    expect(page).toContain(`name="r_${size!.id}_2"`)
    expect(page).toContain('Merkez')

    const wrong = await submit('/results', { [`r_${size!.id}_1`]: 'on', [`r_${size!.id}_2`]: '10' })
    expect(wrong.status).toBe(422)
    expect(wrong.text).toContain('value="on"')
    expect((await submit('/results', { action: 'fill', [`r_${size!.id}_1`]: '10,05', [`r_${size!.id}_2`]: '10,3', [`r_${look!.id}_1`]: '', [`r_${look!.id}_2`]: '' })).status).toBe(303)
    expect(await sheet(id)).toMatchObject({ missing: 0, defects: 1 })
    expect((await web.get(url)).text).toContain('Limit dışı')

    // Belgeden açılan muayenenin malı formdan değiştirilemez.
    expect((await submit('', { lotNo: 'BAŞKA', qtyReceived: '1', notes: 'Not' })).status).toBe(303)
    expect(await inspection(id)).toMatchObject({ lotNo: '', qtyReceived: '6' })

    expect((await submit('/reject', { qtyRejected: '6' })).status).toBe(303)
    const print = (await web.get(`${url}/print`)).text
    for (const text of ['Acme Ticaret A.Ş.', 'Muayene belgesi', 'Tedarik A.Ş.', '10,3 (uygun değil)']) expect(print, text).toContain(text)
    const ncr = (await ncrOf(id))!
    const ncrPage = (await web.get(`/quality/ncrs/${ncr.id}`)).text
    expect(ncrPage).toContain('Mal karantinada')
    expect(ncrPage).toContain('DÖF başlat')
    const capa = await web.post(`/quality/ncrs/${ncr.id}/capa`, {})
    expect(capa.status, capa.text).toBe(303)
    expect((await web.get(capa.headers.get('location')!)).status).toBe(200)
    expect(await ask<Ncr>('get-ncr', { id: ncr.id })).toMatchObject({ capaId: expect.any(String) as string })

    const workspace = (await web.get('/quality/workspace')).text
    for (const text of ['Karantinadaki mal', 'Tedarikçi red oranları', 'Ekran parçası', ncr.number]) expect(workspace, text).toContain(text)
    expect((await web.get('/quality/inspections/reports/suppliers')).text).toContain('Tedarik A.Ş.')
    const csv = await web.get('/quality/inspections/reports/suppliers/export')
    expect(csv.text).toMatch(/PPM[\s\S]*Tedarik A\.Ş\./)
  })

  it('ekran: karantinaya alma düğmesi, elle açılan uygunsuzlukta depo seçimi ve hata mesajı', async () => {
    const p = await product()
    await receive(p.variantId, '4')
    const n = await run<Ncr>('create-ncr', { subject: 'Çizik', sourceType: 'internal', severity: 'minor', variantId: p.variantId, qty: '3' })
    const url = `/quality/ncrs/${n.id}`
    expect((await web.get(url)).text).toContain('Malın deposu')
    const failed = await web.post(`${url}/hold`, {})
    expect(failed.status).toBe(422)
    expect((await web.post(`${url}/hold`, { warehouseId })).status).toBe(303)
    expect(await stock(p.variantId)).toEqual({ onHand: 4, available: 1 })
    const page = (await web.get(url)).text
    expect(page).toContain('Mal karantinada')
    expect(page).not.toContain('Malın deposu')
  })

  it('ekran: hazır AQL tabloları bir kez eklenir; bütün listeler ve yeni kayıt formları açılır', async () => {
    expect((await web.post('/quality/aql-tables/defaults', {})).status).toBe(303)
    const count = (await ask<unknown[]>('list-aql-tables')).length
    expect(count).toBeGreaterThanOrEqual(3)
    await web.post('/quality/aql-tables/defaults', {})
    expect(await ask<unknown[]>('list-aql-tables')).toHaveLength(count)
    for (const path of ['plans', 'inspections', 'ncrs', 'capas', 'capa-actions', 'instruments', 'aql-tables', 'ncr-types'])
      for (const suffix of ['', '/new']) expect((await web.get(`/quality/${path}${suffix}`)).status, path + suffix).toBe(200)
    expect((await web.get('/quality/plans/new')).text).toContain('name="workcenterId"')
    expect((await web.get('/quality/inspections/new')).text).not.toContain('Kaynak belge no')
  })

  it('sevkiyat iptal edilirse açık çıkış muayenesi kapanır', async () => {
    const p = await product()
    await receive(p.variantId, '3')
    await plan({ productId: p.id, trigger: 'delivery' })
    const t = await delivery(p.variantId, '3')
    await deliver()
    await cmd('stock.cancel-transfer.v1', { id: t.id })
    await deliver()
    expect((await inspections(t.id)).map((i) => i.status)).toEqual(['cancelled'])
  })
})

describe('Kalite tek başına', () => {
  it('stok ve üretim kurulu değilken muayene elle açılır, ret uygunsuzluk açar; depo ve iş merkezi alanı görünmez', async () => {
    const harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'quality'] })
    try {
      const { companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
      const cmd = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
      const run = <T = Doc>(name: string, input: unknown) => cmd<T>(`quality.${name}.v1`, input)
      const web = harness.client()
      await web.login(ADMIN.email, ADMIN.password)
      await web.get('/')
      const taxes = await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean }>>('base.list-taxes.v1', {}, companyId)
      const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase')!
      const taxGroupId = (await cmd('product.create-tax-group.v1', { code: 'KDV', name: 'KDV', saleTaxIds: [vat.id], purchaseTaxIds: [vat.id] })).id
      const product = await cmd<Doc & { variants: Array<{ id: string }> }>('product.create-product.v1', { name: 'Parça', type: 'stockable', uomCode: 'C62', taxGroupId })
      await cmd('product.change-lifecycle.v1', { id: product.id, version: product.version, to: 'active' })
      const plan = await run('create-plan', { code: 'KP-1', name: 'Plan', trigger: 'receipt', sampling: 'all', productId: product.id, lines: [PASS_FAIL] })
      const i = await run<Inspection>('create-inspection', { planId: plan.id, variantId: product.variants[0]!.id, qtyReceived: '2' })
      const started = await run<Inspection>('start-inspection', { id: i.id, version: i.version })
      await run('fill-inspection-results', { id: i.id })
      const page = (await web.get(`/quality/inspections/${i.id}`)).text
      expect(page).toContain('Ölçümleri kaydet')
      expect(page).not.toContain('Karantinaya al')
      expect(page).not.toContain('name="warehouseId"')
      expect((await web.get('/quality/plans/new')).text).not.toContain('name="workcenterId"')
      const current = await harness.query<Inspection>('quality.get-inspection.v1', { id: i.id }, companyId)
      expect(started.status).toBe('in_progress')
      expect(await run<Inspection>('reject-inspection', { id: i.id, version: current.version, qtyRejected: '2' })).toMatchObject({ status: 'failed', held: false })
      await harness.drainOutbox()
      expect((await web.get('/quality/workspace')).text).toContain('Açık uygunsuzluk')
    } finally {
      await harness.close()
    }
  }, 120_000)
})
