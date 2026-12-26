/**
 * stock modülü, denetim sonrası tamamlama (Modül Kitapçığı stock): stok yaşlandırma, ABC, devir hızı,
 * ölü stok raporları; bildirimler; genişleme noktaları ve olaylar; lot ve seriler; quants tutarlılık
 * komutu; stok değerleme ve maliyet kapanışı.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localDate } from '@atlas/sdk'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const DAY = 86_400_000
/** Bugünden n gün önce/sonra (YYYY-AA-GG) */
const day = (offset: number) => localDate(new Date(Date.now() + offset * DAY))

interface Transfer {
  id: string
  number: string
  lines: Array<{ id: string }>
}

describe('Stok · analiz raporları, bildirimler, lotlar ve değerleme', () => {
  let harness: HttpHarness
  let companyId: string
  let adminId: string
  let warehouseId: string

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const product = async (name: string, tracking: 'none' | 'lot' | 'serial' = 'none') =>
    (await run<{ variants: Array<{ id: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', tracking })).variants[0]!.id
  const transfer = (type: string, lines: unknown[], extra: Record<string, unknown> = {}) =>
    run<Transfer>('stock.create-transfer.v1', { type, warehouseId, scheduledDate: day(0), lines, ...extra })
  const finish = async (t: Transfer, date: string, lots?: unknown[], qty?: string) => {
    await run('stock.confirm-transfer.v1', { id: t.id })
    return run('stock.validate-transfer.v1', { id: t.id, date, ...(lots ? { lines: [{ lineId: t.lines[0]!.id, qtyDone: qty, lots }] } : {}) })
  }
  const receive = async (variantId: string, qty: string, unitCost: string, date: string, lots?: unknown[]) =>
    finish(await transfer('receipt', [{ variantId, qty, unitCost }]), date, lots, qty)
  const deliver = async (variantId: string, qty: string, date: string) => finish(await transfer('delivery', [{ variantId, qty }]), date)
  const setSettings = async (patch: Record<string, unknown>) => {
    const s = await q<Record<string, unknown>>('stock.get-settings.v1', {})
    return run('stock.update-settings.v1', { ...s, ...patch })
  }
  const flyout = async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    return (await client.get('/notifications/flyout')).text
  }

  let vida: string
  let somun: string
  let pul: string

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'product', 'stock'] })
    const setup = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    adminId = setup.userId
    warehouseId = (await run<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    vida = await product('Vida')
    somun = await product('Somun')
    pul = await product('Pul')
    // Vida: 100 eski + 50 yeni giriş, 120 satış → eldeki 30 yeni girişten.
    await receive(vida, '100', '10', day(-300))
    await receive(vida, '50', '10', day(-10))
    await deliver(vida, '120', day(-5))
    // Somun: 400 gün önce girdi, hiç satılmadı → ölü stok.
    await receive(somun, '10', '5', day(-400))
    // Pul: az tüketim.
    await receive(pul, '100', '1', day(-60))
    await deliver(pul, '10', day(-3))
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('stok yaşlandırma: eldeki miktar en yeni girişlerden kalmış sayılır', async () => {
    const r = await q<{ buckets: string[]; rows: Array<{ variantId: string; qty: string; buckets: string[]; averageAge: number }> }>('stock.report-aging.v1', {})
    expect(r.buckets).toEqual(['0–30', '31–60', '61–90', '91–180', '180+'])
    const v = r.rows.find((x) => x.variantId === vida)!
    expect(v).toMatchObject({ qty: '30.000', averageAge: 10, buckets: ['30.000', '0.000', '0.000', '0.000', '0.000'] })
    const s = r.rows.find((x) => x.variantId === somun)!
    expect(s.buckets[4]).toBe('10.000')
    expect(r.rows.find((x) => x.variantId === pul)!.buckets[1]).toBe('90.000')
  })

  it('ABC: tüketim değerine göre sınıflar; transfer ve giriş tüketim sayılmaz', async () => {
    const r = await q<{ totalValue: string; rows: Array<{ variantId: string; value: string; class: string; share: string }>; summary: Array<{ class: string; count: number }> }>(
      'stock.report-abc.v1',
      {}
    )
    expect(r.totalValue).toBe('1210.00')
    expect(r.rows.map((x) => [x.variantId, x.value, x.class])).toEqual([
      [vida, '1200.00', 'A'],
      [pul, '10.00', 'C'],
    ])
    expect(r.rows[0]!.share).toBe('99.17')
    expect(r.summary.map((s) => [s.class, s.count])).toEqual([
      ['A', 1],
      ['B', 0],
      ['C', 1],
    ])
  })

  it('devir hızı: tüketim maliyeti / ortalama stok değeri', async () => {
    const r = await q<{ rows: Array<{ variantId: string; openingValue: string; closingValue: string; consumedValue: string; turnover: string | null }> }>(
      'stock.report-turnover.v1',
      { from: day(-200), to: day(0) }
    )
    const v = r.rows.find((x) => x.variantId === vida)!
    // Dönem başı 1000, sonu 300 → ortalama 650; tüketim 1200 → devir 1,85.
    expect(v).toMatchObject({ openingValue: '1000.00', closingValue: '300.00', consumedValue: '1200.00', turnover: '1.85' })
    expect(r.rows.find((x) => x.variantId === somun)).toMatchObject({ consumedValue: '0.00', turnover: '0.00' })
  })

  it('ölü stok: verilen süre boyunca tüketilmeyen eldeki stok', async () => {
    const r = await q<{ rows: Array<{ variantId: string; idleDays: number; lastConsumedOn: string | null; value: string }>; totalValue: string }>('stock.report-dead-stock.v1', {})
    expect(r.rows.map((x) => x.variantId)).toEqual([somun])
    expect(r.rows[0]).toMatchObject({ idleDays: 400, lastConsumedOn: null, value: '50.00' })
    const short = await q<{ rows: Array<{ variantId: string }> }>('stock.report-dead-stock.v1', { idleDays: 4 })
    expect(short.rows.map((x) => x.variantId).sort()).toEqual([vida, somun].sort())
  })

  it('bildirimler: SKT yaklaşan lot, geciken transfer, stoğu tükenen ürün, eşik üstü sayım farkı', async () => {
    await setSettings({ alertUserIds: ['NOPE-USER-0000'] }).then(
      () => expect.fail('bilinmeyen kullanıcı kabul edildi'),
      (e: Error) => expect(e.message).toMatch(/Geçersiz girdi/)
    )
    await setSettings({ alertUserIds: [adminId], expiryAlertDays: 15, countAlertValue: '5' })
    expect(await q('stock.get-settings.v1', {})).toMatchObject({ alertUserIds: [adminId], expiryAlertDays: 15, countAlertValue: '5.00' })
    // Bildirim alanları verilmeden kaydedilirse korunur (eski istemciler).
    const s = await q<Record<string, unknown>>('stock.get-settings.v1', {})
    const { alertUserIds: _a, expiryAlertDays: _e, countAlertValue: _c, ...rest } = s
    await run('stock.update-settings.v1', rest)
    expect(await q('stock.get-settings.v1', {})).toMatchObject({ alertUserIds: [adminId], expiryAlertDays: 15 })

    const boya = await product('Boya', 'lot')
    await receive(boya, '5', '2', day(-1), [{ code: 'B-YAKIN', qty: '5', expiryDate: day(7) }])
    await transfer('receipt', [{ variantId: pul, qty: '1', unitCost: '1' }], { scheduledDate: day(-2) })
    const result = await run<{ expiringLots: number; lateTransfers: number; notified: number }>('stock.send-alerts.v1', {})
    expect(result).toMatchObject({ expiringLots: 1, lateTransfers: 1, notified: 2 })

    // Stoğu biten ürün: kullanılabilir miktar sıfıra düşünce stock.low-stock.v1 ve bildirim.
    await deliver(somun, '10', day(0))
    const outbox = await harness.drainOutbox()
    expect(outbox.dead).toBe(0)
    const db = new Database(harness.dbFile, { readonly: true })
    const names = (db.prepare('SELECT event_name FROM core_outbox').all() as Array<{ event_name: string }>).map((r) => r.event_name)
    db.close()
    expect(names).toEqual(expect.arrayContaining(['stock.low-stock.v1', 'stock.delivery-requested.v1']))

    // Sayım farkı 3 × 10 = 30 > 5 eşiği.
    const c = await run<{ id: string; lines: Array<{ id: string; variantId: string }> }>('stock.create-count.v1', {
      warehouseId,
      type: 'product',
      variantIds: [vida],
      countDate: day(0),
      freeze: false,
    })
    const started = await run<{ lines: Array<{ id: string; variantId: string }> }>('stock.start-count.v1', { id: c.id })
    await run('stock.save-count-entries.v1', { id: c.id, entries: [{ lineId: started.lines[0]!.id, qtyCounted: '33' }] })
    await run('stock.review-count.v1', { id: c.id })
    await run('stock.validate-count.v1', { id: c.id })

    const text = await flyout()
    expect(text).toContain('1 lotun son kullanma tarihi 15 gün içinde doluyor')
    expect(text).toContain('gecikti')
    expect(text).toContain('stokta kullanılabilir miktar kalmadı')
    expect(text).toContain('sayım farkı eşiği aşıldı')
  })

  it('lot ve seriler: liste, lot kaydı ve ek bilgiler (özel alan)', async () => {
    await run('base.save-custom-field.v1', { resourceType: 'stock.lot', code: 'analiz_no', label: 'Analiz no', type: 'text' })
    const [lot] = await q<Array<{ id: string; code: string; qty: string; expiryDate: string }>>('stock.list-lots-overview.v1', { search: 'b-yakın', inStock: true })
    expect(lot).toMatchObject({ code: 'B-YAKIN', qty: '5.000', expiryDate: day(7) })
    const saved = await run<{ custom: { values: Record<string, unknown> }; moves: unknown[]; quants: Array<{ locationPath: string }> }>('stock.save-lot-custom-fields.v1', {
      id: lot!.id,
      custom: { analiz_no: 'AN-42' },
    })
    expect(saved.custom.values).toEqual({ analiz_no: 'AN-42' })
    expect(saved.quants.map((x) => x.locationPath)).toEqual(['MRK'])
    expect(saved.moves).toHaveLength(1)
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    expect((await client.get('/stock/lots')).text).toContain('B-YAKIN')
    const page = await client.get(`/stock/lots/${lot!.id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Analiz no')
    expect(page.text).toContain('AN-42')
  })

  it('tutarlılık: quants hareketlerle karşılaştırılır ve düzeltilir (iş kuralı 1)', async () => {
    expect(await run('stock.check-consistency.v1', {})).toMatchObject({ differences: [], repaired: 0 })
    const db = new Database(harness.dbFile)
    db.prepare("UPDATE stock_quants SET qty = '999.000' WHERE variant_id = ?").run(pul)
    db.close()
    const found = await run<{ differences: Array<{ variantId: string; quantQty: string; movesQty: string }> }>('stock.check-consistency.v1', {})
    expect(found.differences).toEqual([expect.objectContaining({ variantId: pul, quantQty: '999.000', movesQty: '90.000' })])
    expect(await run('stock.check-consistency.v1', { repair: true })).toMatchObject({ repaired: 1 })
    expect(await run('stock.check-consistency.v1', {})).toMatchObject({ differences: [] })
    expect((await q<{ onHand: string }>('stock.get-availability.v1', { variantId: pul })).onHand).toBe('90.000')
  })

  it('stok değerleme ve maliyet kapanışı', async () => {
    const list = await q<{ rows: Array<{ accountRole: string; value: string }>; totals: Array<{ accountRole: string; value: string }> }>('stock.list-valuations.v1', {
      from: day(-450),
      to: day(0),
    })
    expect(list.rows.length).toBeGreaterThan(0)
    expect(list.totals.find((t) => t.accountRole === 'inventory')).toBeDefined()
    const sales = await q<{ rows: Array<{ value: string }> }>('stock.list-valuations.v1', { from: day(-450), to: day(0), accountRole: 'cogs' })
    expect(sales.rows.length).toBeGreaterThan(0)

    const now = new Date()
    const month = (back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7)
    await expect(run('stock.close-cost-period.v1', { period: month(0) })).rejects.toThrow(/Geçersiz girdi/)
    const first = await run<{ period: string; totalValue: string }>('stock.close-cost-period.v1', { period: month(3) })
    expect(first.period).toBe(month(3))
    await expect(run('stock.close-cost-period.v1', { period: month(3) })).rejects.toThrow(/zaten kapatıldı/)
    await expect(run('stock.close-cost-period.v1', { period: month(1) })).rejects.toThrow(/sırayla/)
    await run('stock.close-cost-period.v1', { period: month(2) })
    expect((await q<unknown[]>('stock.list-cost-closings.v1', {})).length).toBe(2)

    // Kapanan döneme hareket yazılamaz; sonraki ay açıktır.
    const item = await product('Dönem ürünü')
    await expect(receive(item, '1', '10', `${month(2)}-15`)).rejects.toThrow(/maliyet dönemi kapalı/)
    await receive(item, '1', '10', `${month(1)}-01`)
  })

  it('ekranlar: raporlar, değerleme, kapanış, lotlar ve ayarlar açılır', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    for (const [path, text] of [
      ['/stock/reports/aging', 'Stok yaşlandırma'],
      ['/stock/reports/abc', 'ABC analizi'],
      ['/stock/reports/turnover', 'Stok devir hızı'],
      ['/stock/reports/dead-stock', 'Ölü stok'],
      ['/stock/valuations', 'Stok değerleme'],
      ['/stock/cost-closings', 'Maliyet kapanışı'],
      ['/stock/settings', 'Depo sorumluları'],
    ] as const) {
      const page = await client.get(path)
      expect(page.status, path).toBe(200)
      expect(page.text, path).toContain(text)
    }
    const checked = await client.post('/stock/settings/consistency', {})
    expect(checked.status).toBe(200)
    expect(checked.text).toContain('quants hareketlerle tutarlı')
  })

  it('irsaliye çıktısı: antet, taşıma bilgileri ve "Yazdırıldı" kaydı', async () => {
    const t = await transfer('delivery', [{ variantId: pul, qty: '1' }], { carrier: 'Hızlı Kargo', vehiclePlate: '34 ABC 123', driverName: 'Ali Veli' })
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    expect((await client.get(`/stock/transfers/${t.id}`)).text).toContain(`/stock/transfers/${t.id}/print`)
    const page = await client.get(`/stock/transfers/${t.id}/print`)
    expect(page.status).toBe(200)
    for (const text of ['Acme Ticaret A.Ş.', 'Sevk irsaliyesi', t.number, 'Hızlı Kargo', '34 ABC 123', 'Ali Veli', 'Teslim alan']) expect(page.text).toContain(text)
    const db = new Database(harness.dbFile, { readonly: true })
    const row = db.prepare("SELECT resource_type FROM core_activity WHERE resource_id = ? AND body = 'Yazdırıldı.'").get(t.id) as { resource_type: string } | undefined
    db.close()
    expect(row?.resource_type).toBe('stock.transfer')
  })
})
