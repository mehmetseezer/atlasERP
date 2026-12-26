/**
 * assets modülü (Modül Kitapçığı assets, MVP ve v1.1). Kabul kriterleri "kabul N" ile işaretlidir.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
interface Doc {
  id: string
  version: number
  status: string
}
interface Asset extends Doc {
  code: string
  method: string | null
  usefulLifeMonths: number | null
  acquisitionCost: string
  vendorBillId: string | null
}
interface Line {
  period: string
  amount: string
  accumulated: string
  bookValue: string
  status: string
}
interface Pending extends Doc {
  invoiceLineId: string
  description: string
  amount: string
  qty: string
  assetId: string | null
}

describe('Sabit kıymetler', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let customer: string
  let supplier: string
  let saleVat: string
  let furniture: string
  let vehicles: string

  const run = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`assets.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}) => harness.query<T>(`assets.${name}.v1`, input, companyId)
  const fin = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`finance.${name}.v1`, input, companyId)
  const schedule = (id: string) => ask<Line[]>('get-asset-schedule', { id })
  const asset = (id: string) => ask<Asset>('get-asset', { id })
  const create = (code: string, over: Record<string, unknown> = {}) =>
    run<Asset>('create-asset', { code, name: `Kıymet ${code}`, classId: furniture, acquisitionDate: '2026-01-05', inServiceDate: '2026-01-05', acquisitionCost: '120000', ...over })
  const commission = async (code: string, over: Record<string, unknown> = {}) => {
    const a = await create(code, over)
    return run<Asset>('commission-asset', { id: a.id, version: a.version })
  }
  const depreciate = async (period: string) => {
    const r = await run('create-depreciation-run', { period })
    return run<Doc & { total: string }>('post-depreciation-run', { id: r.id, version: r.version })
  }
  const events = <T>(name: string) => {
    const db = new Database(harness.dbFile, { readonly: true })
    const rows = db.prepare('SELECT payload FROM core_outbox WHERE event_name = ?').all(name) as Array<{ payload: string }>
    db.close()
    return rows.map((r) => JSON.parse(r.payload) as T)
  }
  const bill = async (lines: Array<Record<string, unknown>>, over: Record<string, unknown> = {}) => {
    const draft = await fin('create-vendor-bill', { partnerId: supplier, invoiceDate: '2026-02-10', dueDate: '2026-02-10', currencyCode: 'TRY', supplierInvoiceNo: `S${Math.random().toString().slice(2, 10)}`, lines, ...over })
    const posted = await fin('post-vendor-bill', { id: draft.id, version: draft.version })
    await harness.drainOutbox()
    return posted
  }
  const pendingOf = async (billId: string) =>
    (await ask<Array<Pending & { vendorBillId: string }>>('list-pending-acquisitions')).filter((p) => p.vendorBillId === billId)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'assets'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const partner = async (name: string, taxId: string, role: string) =>
      withInvoiceAddress(harness, companyId, (await harness.dispatch<Doc>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'DE', foreignTaxId: taxId, roles: [role] }, companyId)).id)
    customer = await partner('Nordwind GmbH', 'DE100000001', 'customer')
    supplier = await partner('Südwerk GmbH', 'DE100000002', 'supplier')
    const taxes = await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean; rateText: string }>>('base.list-taxes.v1', {}, companyId)
    saleVat = taxes.find((t) => t.type === 'vat' && t.isActive && t.rateText === '%20' && ['sale', 'both'].includes(t.scope))!.id
    await run('load-default-classes', {})
    const classes = await ask<Array<{ id: string; code: string }>>('list-classes')
    furniture = classes.find((c) => c.code === 'MOBILYA')!.id
    vehicles = classes.find((c) => c.code === 'TASIT')!.id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 1: 120.000 TL, 5 yıl, normal yöntem kartın amortismanı ayda 2.000, yılda 24.000 TL', async () => {
    const a = await create('K1', { inServiceDate: undefined })
    // Ömür ve yöntem sınıftan gelir; kullanıma alma tarihi olmadan plan yapılmaz ve kart kullanıma alınmaz.
    expect(a).toMatchObject({ status: 'draft', usefulLifeMonths: 60, method: 'straight' })
    expect(await schedule(a.id)).toEqual([])
    await expect(run('commission-asset', { id: a.id, version: a.version })).rejects.toThrow(/Kullanıma alma tarihi/)
    const saved = await run<Asset>('update-asset', { id: a.id, version: a.version, code: 'K1', name: 'Raf', classId: furniture, acquisitionDate: '2026-01-05', inServiceDate: '2026-01-05', acquisitionCost: '120000' })
    const lines = await schedule(a.id)
    expect(lines).toHaveLength(60)
    expect(lines.every((l) => l.amount === '2000.00' && l.status === 'planned')).toBe(true)
    expect(lines[11]).toMatchObject({ period: '2026-12', accumulated: '24000.00', bookValue: '96000.00' })
    expect(await run('commission-asset', { id: a.id, version: saved.version })).toMatchObject({ status: 'in_service' })
    expect(events('assets.asset-in-service.v1')).toContainEqual(expect.objectContaining({ assetId: a.id }))
  })

  it('kabul 2: azalan bakiyelerde son yıl net defter değeri sıfırlanır', async () => {
    const a = await commission('K2', { method: 'declining' })
    const lines = await schedule(a.id)
    expect(lines[11]).toMatchObject({ accumulated: '48000.00', bookValue: '72000.00' })
    expect(lines.at(-1)).toMatchObject({ period: '2030-12', bookValue: '0.00' })
  })

  it('kabul 3: yıl içinde alınan binek otomobilde kıst zorunludur; kalan pay son yıla eklenir', async () => {
    const car = await commission('OTO', { classId: vehicles, isPassengerCar: true, prorata: false, usefulLifeMonths: 60, acquisitionDate: '2026-03-15', inServiceDate: '2026-03-15' })
    expect(car).toMatchObject({ status: 'in_service', prorata: true })
    const lines = await schedule(car.id)
    expect(lines[0]).toMatchObject({ period: '2026-03', amount: '2000.00' })
    expect(lines.filter((l) => l.period.startsWith('2026'))).toHaveLength(10)
    expect(lines.at(-1)).toMatchObject({ period: '2030-12', amount: '2333.33', bookValue: '0.00' })
    const d = await run('create-disposal', { assetId: car.id, kind: 'loss', disposedOn: '2026-03-20' })
    await run('complete-disposal', { id: d.id, version: d.version })
  })

  it('yeniden değerleme bedeli ve birikmişi aynı oranla artırır; elden çıkarmada fon payı olayda gelir', async () => {
    const old = await commission('ESKI', { acquisitionDate: '2024-01-10', inServiceDate: '2024-01-10', acquisitionCost: '60000' })
    const r = await run('create-revaluation', { period: '2025-12', rate: '25,49' })
    // Dönemin amortismanı kesinleşmeden değerleme yapılmaz.
    await expect(run('post-revaluation', { id: r.id, version: r.version })).rejects.toThrow(/amortisman/)
    await depreciate('2025-12')
    expect(await ask('get-revaluation-lines', { id: r.id })).toMatchObject([{ code: 'ESKI', cost: '60000.00', accumulated: '24000.00', costIncrease: '15294.00', accumulatedIncrease: '6117.60' }])
    expect(await run('post-revaluation', { id: r.id, version: r.version })).toMatchObject({ status: 'posted', costIncrease: '15294.00', accumulatedIncrease: '6117.60' })
    expect(await ask('get-asset-values', { id: old.id })).toMatchObject({ cost: '75294.00', accumulated: '30117.60', bookValue: '45176.40', events: [{ type: 'revaluation', rate: '25.49' }] })
    const next = (await schedule(old.id)).find((l) => l.status === 'planned')!
    expect(next).toMatchObject({ period: '2026-01', amount: '1254.90' })
    // Aynı yıl ikinci kez değerlenmez.
    const again = await run('create-revaluation', { period: '2025-12', rate: '10' })
    await expect(run('post-revaluation', { id: again.id, version: again.version })).rejects.toThrow(/değerlenecek kıymet yok/)
    expect(events('assets.revalued.v1')).toMatchObject([{ date: '2025-12-31', lines: [{ accountGroup: 'fixture', costIncrease: '15294.00' }] }])
    const d = await run('create-disposal', { assetId: old.id, kind: 'scrap', disposedOn: '2025-12-31' })
    await run('complete-disposal', { id: d.id, version: d.version })
    expect(events('assets.disposed.v1')).toContainEqual(expect.objectContaining({ assetId: old.id, cost: '75294.00', accumulated: '30117.60', revaluationSurplus: '9176.40' }))
  })

  it('kabul 4: dönem bir kez kesinleşir; dönemler sırayla işler, kesinleşen satır değişmez', async () => {
    const [k1, k2] = ['K1', 'K2'].map((code) => ask<Asset[]>('find-assets', { text: code }).then((r) => r[0]!))
    const [first, second] = [await k1!, await k2!]
    const jan = await depreciate('2026-01')
    expect(jan).toMatchObject({ status: 'posted', total: '6000.00' })
    await expect(run('create-depreciation-run', { period: '2026-01' })).rejects.toThrow()
    await expect(run('post-depreciation-run', { id: jan.id, version: jan.version })).rejects.toThrow(/bu durumda yapılamaz/)
    await expect(run('delete-depreciation-run', { id: jan.id })).rejects.toThrow()
    await expect(run('create-depreciation-run', { period: '2025-12' })).rejects.toThrow()
    await expect(run('create-depreciation-run', { period: '2999-01' })).rejects.toThrow()
    const event = events<{ period: string; total: string; sourceType: string; lines: unknown[] }>('assets.depreciation-posted.v1').find((e) => e.period === '2026-01')
    expect(event).toMatchObject({ period: '2026-01', sourceType: 'run', total: '6000.00' })
    expect(event!.lines).toContainEqual({ assetId: second.id, classId: furniture, costCenter: '', accountGroup: 'fixture', amount: '4000.00' })

    // Ömür kısalınca kalan değer kalan aylara yayılır; kesinleşmiş ocak aynı kalır, bedel artık değişmez.
    const input = { id: first.id, version: first.version, code: 'K1', name: 'Raf', classId: furniture, acquisitionDate: '2026-01-05', inServiceDate: '2026-01-05', acquisitionCost: '120000', method: 'straight' }
    await expect(run('update-asset', { ...input, usefulLifeMonths: 60, acquisitionCost: '90000' })).rejects.toThrow()
    await run('update-asset', { ...input, usefulLifeMonths: 41 })
    const lines = await schedule(first.id)
    expect(lines).toHaveLength(41)
    expect(lines[0]).toMatchObject({ amount: '2000.00', status: 'posted' })
    expect(lines[1]).toMatchObject({ amount: '2950.00', status: 'planned' })
    await expect(run('delete-asset', { id: first.id })).rejects.toThrow(/Yalnızca "Taslak"/)
  })

  it('geç girilen kıymetin geçmiş ayları sonraki çalıştırmaya girer; amortismanı biten kart aktif kalır', async () => {
    const late = await commission('GEC', { acquisitionCost: '3000', usefulLifeMonths: 3 })
    const run2 = await run('create-depreciation-run', { period: '2026-04' })
    const preview = await ask<Array<{ code: string; amount: string }>>('get-depreciation-run-lines', { id: run2.id })
    expect(preview.find((l) => l.code === 'GEC')).toMatchObject({ amount: '3000.00' })
    await run('post-depreciation-run', { id: run2.id, version: run2.version })
    expect(await ask('get-depreciation-run-lines', { id: run2.id })).toEqual(preview)
    expect(await asset(late.id)).toMatchObject({ status: 'fully_depreciated' })
  })

  it('kabul 5: satılan kartta satış faturası taslağı açılır ve olay yayımlanır', async () => {
    const a = (await ask<Asset[]>('find-assets', { text: 'K2' }))[0]!
    const base = { assetId: a.id, kind: 'sale', disposedOn: '2026-06-20' }
    const incomplete = await run('create-disposal', base)
    await expect(run('complete-disposal', { id: incomplete.id, version: incomplete.version })).rejects.toThrow()
    // Kesinleşmiş nisan amortismanından önceki aya elden çıkarılamaz.
    const early = await run('update-disposal', { ...base, id: incomplete.id, version: incomplete.version, disposedOn: '2026-03-10', saleAmount: '80000', buyerId: customer, saleTaxId: saleVat })
    await expect(run('complete-disposal', { id: early.id, version: early.version })).rejects.toThrow()
    expect(await asset(a.id)).toMatchObject({ status: 'in_service' })

    const ready = await run('update-disposal', { ...base, id: early.id, version: early.version, saleAmount: '80000', buyerId: customer, saleTaxId: saleVat })
    const done = await run<Doc & { invoiceId: string; cost: string; accumulated: string }>('complete-disposal', { id: ready.id, version: ready.version })
    // Azalan bakiyeler: ilk yıl ayda 4.000; haziran dahil altı ay.
    expect(done).toMatchObject({ status: 'done', cost: '120000.00', accumulated: '24000.00' })
    expect(await asset(a.id)).toMatchObject({ status: 'disposed' })
    expect((await schedule(a.id)).every((l) => l.status === 'posted')).toBe(true)

    const invoice = await harness.query<{ status: string; partnerId: string; source: unknown; totals: { total: string }; lines: Array<{ accountRole: string }> }>('finance.get-invoice.v1', { id: done.invoiceId }, companyId)
    expect(invoice).toMatchObject({ status: 'draft', partnerId: customer, source: { module: 'assets', type: 'assets.disposal', id: done.id }, totals: { total: '96000.00' } })
    expect(invoice.lines).toMatchObject([{ accountRole: 'asset' }])
    expect(events('assets.disposed.v1')).toContainEqual(
      { disposalId: done.id, number: expect.any(String), accountGroup: 'fixture', assetId: a.id, classId: furniture, kind: 'sale', date: '2026-06-20', cost: '120000.00', accumulated: '24000.00', saleAmount: '80000.00' }
    )
    expect(events('assets.depreciation-posted.v1')).toContainEqual(expect.objectContaining({ sourceType: 'disposal', period: '2026-06', total: '8000.00' }))

    const again = await run('create-disposal', { ...base, kind: 'scrap' })
    await expect(run('complete-disposal', { id: again.id, version: again.version })).rejects.toThrow()
    await run('delete-disposal', { id: again.id })
  })

  it('değer artışı kalan ömre yayılır; amortismanı biten kıymet ömür uzatılınca yeniden ayrılır', async () => {
    const a = (await ask<Asset[]>('find-assets', { text: 'K1' }))[0]!
    const add = async (assetId: string, over: Record<string, unknown>) => {
      const d = await run('create-improvement', { assetId, happenedOn: '2026-05-10', amount: '37000', description: 'Yenileme', ...over })
      return run('complete-improvement', { id: d.id, version: d.version })
    }
    // Kesinleşmiş nisandan önceye yazılmaz.
    await expect(add(a.id, { happenedOn: '2026-03-10' })).rejects.toThrow()
    await add(a.id, {})
    expect((await schedule(a.id))[4]).toMatchObject({ period: '2026-05', amount: '3950.00' })
    expect(await ask('get-asset-values', { id: a.id })).toMatchObject({ cost: '157000.00' })
    const done = (await ask<Asset[]>('find-assets', { text: 'GEC' }))[0]!
    await expect(add(done.id, { amount: '1200' })).rejects.toThrow()
    await add(done.id, { amount: '1200', extraLifeMonths: 12 })
    expect(await asset(done.id)).toMatchObject({ status: 'in_service', usefulLifeMonths: 16 })
    expect((await schedule(done.id)).filter((l) => l.status === 'planned')).toMatchObject(Array.from({ length: 12 }, () => ({ amount: '100.00' })))
  })

  it('transfer yeri, sorumluyu ve masraf merkezini değiştirir; sayım farkı transfere çevrilir', async () => {
    const place = (code: string) => run('create-location', { code, name: `Yer ${code}` })
    const [office, depot] = [await place('OFIS'), await place('DEPO')]
    const [x, y, z] = [await commission('S1', { barcode: 'ETK-1' }), await commission('S2'), await commission('S3', { serialNo: 'SN-3' })]
    await expect(create('S9', { barcode: 'ETK-1' })).rejects.toThrow()
    const move = async (assets: Asset[], over: Record<string, unknown>) => {
      const d = await run('create-transfer', { happenedOn: '2026-06-01', lines: assets.map((a) => ({ assetId: a.id })), ...over })
      return run('complete-transfer', { id: d.id, version: d.version })
    }
    await expect(move([x!], {})).rejects.toThrow(/en az birini/)
    await move([x!, y!], { locationId: office.id, costCenter: 'YON' })
    await move([z!], { locationId: depot.id })
    await expect(move([z!], { locationId: depot.id })).rejects.toThrow()
    expect(await asset(x!.id)).toMatchObject({ locationId: office.id, costCenter: 'YON' })
    expect(events('assets.transferred.v1')).toHaveLength(2)

    const c = await run('create-count', { countedOn: '2026-07-01', locationId: office.id })
    await expect(run('scan-count-asset', { id: c.id, code: 'ETK-1' })).rejects.toThrow(/süren sayımda/)
    const started = await run('start-count', { id: c.id, version: c.version })
    expect(await run('scan-count-asset', { id: c.id, code: 'ETK-1' })).toMatchObject({ code: 'S1', result: 'found' })
    expect(await run('scan-count-asset', { id: c.id, code: 'SN-3' })).toMatchObject({ code: 'S3', result: 'unexpected' })
    await expect(run('scan-count-asset', { id: c.id, code: 'YOK' })).rejects.toThrow()
    expect((await web.post(`/assets/counts/${c.id}/scan`, { code: 'YOK' })).status).toBe(422)
    // Sayılmayan satır işaretsiz ve düzenlenebilir gelir; görülen satır işaretlidir.
    const boxes = [...(await web.get(`/assets/counts/${c.id}`)).text.matchAll(/<input type="checkbox"[^>]*aria-label="(\w+) bulundu"([^>]*)>/g)]
    expect(Object.fromEntries(boxes.map(([, code, rest]) => [code, rest!.includes('checked')]))).toEqual({ S1: true, S2: false, S3: true })
    expect(boxes.some(([, , rest]) => rest!.includes('disabled'))).toBe(false)
    await run('complete-count', { id: c.id, version: started.version })
    expect(await ask('get-count-lines', { id: c.id })).toMatchObject([{ code: 'S1', result: 'found' }, { code: 'S2', result: 'missing' }, { code: 'S3', result: 'unexpected' }])
    const { transferId } = await run<{ transferId: string }>('open-count-transfer', { id: c.id })
    expect(await ask('get-transfer', { id: transferId })).toMatchObject({ status: 'draft', locationId: office.id, lines: [{ assetId: z!.id }] })
  })

  it('hurdada fatura açılmaz', async () => {
    const a = await commission('HURDA', { acquisitionCost: '6000' })
    const d = await run('create-disposal', { assetId: a.id, kind: 'scrap', disposedOn: '2026-05-31' })
    expect(await run('complete-disposal', { id: d.id, version: d.version })).toMatchObject({ status: 'done', invoiceId: null, accumulated: '500.00' })
  })

  it('kabul 6: sabit kıymet satırlı alış faturası bekleyen edinim oluşturur; satır bir kez düşer', async () => {
    const posted = await bill([
      { description: 'Dizüstü bilgisayar', qty: '3', unitPrice: '10000', accountRole: 'asset' },
      { description: 'Kırtasiye', qty: '1', unitPrice: '500', accountRole: 'expense' },
    ])
    const rows = await pendingOf(posted.id)
    expect(rows).toMatchObject([{ status: 'pending', description: 'Dizüstü bilgisayar', amount: '30000.00' }])
    const [admin] = await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId)
    await expect(run('create-pending-acquisition', { ...rows[0], invoiceNo: 'X', invoiceDate: '2026-02-10', vendorBillId: posted.id, invoiceLineId: 'elle' }, admin!.id)).rejects.toThrow(/yalnızca alış faturasından/)

    // Üç karta bölünür; kuruş kaybolmaz.
    const p = rows[0]!
    const carded = await run<Pending>('card-pending-acquisition', { id: p.id, version: p.version, classId: furniture, code: 'PC', name: 'Dizüstü', count: 3 })
    expect(carded).toMatchObject({ status: 'carded' })
    const cards = await ask<Asset[]>('find-assets', { text: 'PC-' })
    expect(cards.map((c) => [c.code, c.acquisitionCost, c.status, c.vendorBillId])).toEqual(['PC-1', 'PC-2', 'PC-3'].map((c) => [c, '10000.00', 'draft', posted.id]))
    await expect(run('card-pending-acquisition', { id: p.id, version: carded.version, classId: furniture, code: 'PC9', name: 'x' })).rejects.toThrow(/bu durumda/)
  })

  it('bekleyen edinim taslak karta eklenir, yok sayılır ve geri alınır', async () => {
    const posted = await bill([{ description: 'Montaj', qty: '1', unitPrice: '2500.50', accountRole: 'asset' }, { description: 'Nakliye', qty: '1', unitPrice: '100', accountRole: 'asset' }, { description: 'Yükseltme', qty: '1', unitPrice: '750', accountRole: 'asset' }])
    const [montaj, nakliye] = ['Montaj', 'Nakliye']
    const rows = await pendingOf(posted.id)
    const m = rows.find((r) => r.description === montaj)!
    const m2 = rows.find((r) => r.description === 'Yükseltme')!
    const target = (await ask<Asset[]>('find-assets', { text: 'PC-1' }))[0]!
    await run('card-pending-acquisition', { id: m.id, version: m.version, assetId: target.id })
    expect(await asset(target.id)).toMatchObject({ acquisitionCost: '12500.50', code: 'PC-1' })
    const inUse = (await ask<Asset[]>('find-assets', { text: 'K1' }))[0]!
    const n = rows.find((r) => r.description === nakliye)!
    const sold = (await ask<Asset[]>('find-assets', { text: 'K2' }))[0]!
    await expect(run('card-pending-acquisition', { id: n.id, version: n.version, assetId: sold.id })).rejects.toThrow()
    // Kullanımdaki karta eklenen tutar değer artışı taslağı olur.
    await run('card-pending-acquisition', { id: m2.id, version: m2.version, assetId: inUse.id })
    expect((await ask<Array<Doc & { assetId: string; amount: string }>>('list-improvements')).find((d) => d.assetId === inUse.id)).toMatchObject({ status: 'draft', amount: '750.00' })
    const ignored = await run('ignore-pending-acquisition', { id: n.id, version: n.version })
    expect(ignored).toMatchObject({ status: 'ignored' })
    expect(await run('restore-pending-acquisition', { id: n.id, version: ignored.version })).toMatchObject({ status: 'pending' })
  })

  it('fatura iptal edilince bekleyen edinimi kapanır, karta dönüşmüşse karta uyarı düşer', async () => {
    const posted = await bill([{ description: 'Yazıcı', qty: '1', unitPrice: '4000', accountRole: 'asset' }, { description: 'Tarayıcı', qty: '1', unitPrice: '3000', accountRole: 'asset' }])
    const y = (await pendingOf(posted.id)).find((r) => r.description === 'Yazıcı')!
    await run('card-pending-acquisition', { id: y.id, version: y.version, classId: furniture, code: 'YZC', name: 'Yazıcı' })
    const now = await harness.query<Doc>('finance.get-vendor-bill.v1', { id: posted.id }, companyId)
    await fin('cancel-vendor-bill', { id: posted.id, version: now.version, reason: 'Yanlış fatura' })
    await harness.drainOutbox()
    expect(Object.fromEntries((await pendingOf(posted.id)).map((r) => [r.description, r.status]))).toEqual({ Yazıcı: 'carded', Tarayıcı: 'ignored' })
  })

  it('ekranlar açılır, form hatası alanında görünür, oturumsuz ve izinsiz erişim reddedilir', async () => {
    const [card] = await ask<Asset[]>('find-assets', { text: 'K1' })
    const [first] = await ask<Doc[]>('list-depreciation-runs')
    const [sold] = await ask<Doc[]>('list-disposals')
    const [revalued] = await ask<Doc[]>('list-revaluations')
    const [moved] = await ask<Doc[]>('list-transfers')
    const [counted] = await ask<Doc[]>('list-counts')
    const open = (await ask<Pending[]>('list-pending-acquisitions')).find((p) => p.status === 'pending')!
    const pages = ['workspace', 'assets', 'assets/new', `assets/${card!.id}`, 'assets/reports/list', 'classes', 'classes/new', 'locations', 'locations/new', 'depreciation-runs', 'depreciation-runs/new', `depreciation-runs/${first!.id}`, 'disposals', 'disposals/new', `disposals/${sold!.id}`, 'disposals/reports/summary', 'pending-acquisitions', `pending-acquisitions/${open.id}`, 'settings', 'pages/overview', 'assets/labels', 'improvements', 'improvements/new', 'revaluations', 'revaluations/new', `revaluations/${revalued!.id}`, 'transfers', 'transfers/new', `transfers/${moved!.id}`, 'counts', 'counts/new', `counts/${counted!.id}`]
    const anonymous = harness.client()
    for (const path of pages) {
      expect((await web.get(`/assets/${path}`)).status, path).toBe(200)
      expect((await anonymous.get(`/assets/${path}`)).status, path).not.toBe(200)
    }
    expect((await web.get(`/assets/assets/${card!.id}`)).text).toMatch(/Amortisman tablosu[\s\S]*Olaylar/)
    expect((await web.get(`/assets/pending-acquisitions/${open.id}`)).text).toContain('doğrudan gider yazma sınırını')
    const bad = await web.post(`/assets/pending-acquisitions/${open.id}/card`, { code: '', name: 'x', classId: furniture, count: '1' })
    expect(bad.status).toBe(422)
    const ok = await web.post(`/assets/pending-acquisitions/${open.id}/card`, { code: 'NKL', name: 'Nakliye', classId: furniture, count: '1' })
    expect(ok.status).toBe(303)
    expect(ok.headers.get('location')).toMatch(/\/assets\/assets\//)

    const user = { name: 'Depo', email: 'depo@acme.test', password: 'Guclu-Anahtar-12' }
    await harness.dispatch('base.create-user.v1', user, companyId)
    const guest = harness.client()
    await guest.login(user.email, user.password)
    for (const path of pages) expect((await guest.get(`/assets/${path}`)).status, path).not.toBe(200)
  })

  it('ayarlar: azalan bakiyeler üst oranı sonraki planlara uygulanır', async () => {
    await expect(run('update-settings', { version: 0, decliningMaxRate: '150', directExpenseLimit: '12000' })).rejects.toThrow()
    await run('update-settings', { version: 0, decliningMaxRate: '25', directExpenseLimit: '12000', prorataAll: true })
    const a = await create('ORAN', { method: 'declining' })
    expect(a).toMatchObject({ prorata: true })
    expect((await schedule(a.id))[11]).toMatchObject({ accumulated: '30000.00' })
  })
})
