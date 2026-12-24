/**
 * stock modülü, dördüncü dilim (Modül Kitapçığı stock): sayım (kabul 6, iş kuralı 11) ve stok
 * raporları (envanter, SKT, sayım farkları).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localDate } from '@atlas/sdk'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
/** Sayım tarihi bugün olmalı: tarihsiz doğrulanan girişler bugünün tarihini alır ve hareket listesi tarihe göre sıralanır. */
const TODAY = localDate(new Date())

interface CountLine {
  id: string
  variantId: string
  locationPath: string
  lotCode: string | null
  qtyExpected: string
  qtyCounted: string | null
  difference: string | null
}
interface Count {
  id: string
  number: string
  status: string
  freeze: boolean
  lineCount: number
  differenceCount: number
  lines: CountLine[]
}
interface Move {
  qty: string
  value: string
  fromLocationPath: string
  toLocationPath: string
  reason: string
}

describe('Stok · sayım ve raporlar', () => {
  let harness: HttpHarness
  let companyId: string
  let warehouseId: string
  let shelfId: string

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const product = async (name: string, tracking: 'none' | 'lot' | 'serial' = 'none') =>
    (await run<{ variants: Array<{ id: string }> }>('product.create-product.v1', { name, type: 'stockable', uomCode: 'C62', tracking })).variants[0]!.id
  const receive = async (variantId: string, qty: string, unitCost: string, opts: { lots?: unknown[]; to?: string; date?: string } = {}) => {
    const t = await run<{ id: string; lines: Array<{ id: string }> }>('stock.create-transfer.v1', {
      type: 'receipt',
      warehouseId,
      scheduledDate: opts.date ?? TODAY,
      ...(opts.to ? { toLocationId: opts.to } : {}),
      lines: [{ variantId, qty, unitCost }],
    })
    await run('stock.confirm-transfer.v1', { id: t.id })
    await run('stock.validate-transfer.v1', {
      id: t.id,
      ...(opts.date ? { date: opts.date } : {}),
      ...(opts.lots ? { lines: [{ lineId: t.lines[0]!.id, qtyDone: qty, lots: opts.lots }] } : {}),
    })
  }
  const onHand = async (variantId: string) => (await q<{ onHand: string }>('stock.get-availability.v1', { variantId })).onHand
  const line = (c: Count, variantId: string) => c.lines.find((l) => l.variantId === variantId)!

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'product', 'stock'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    warehouseId = (await run<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    shelfId = (await run<{ id: string }>('stock.create-location.v1', { warehouseId, code: 'A', name: 'A rafı', usage: 'internal' })).id
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('sayım farkı (+3, −2) için sayım farkı lokasyonuna hareketler ve değerleme kaydı oluşur (kabul 6)', async () => {
    const a = await product('Vida')
    const b = await product('Somun')
    await receive(a, '10', '10', { to: shelfId })
    await receive(b, '10', '5', { to: shelfId })
    const draft = await run<Count>('stock.create-count.v1', { warehouseId, locationId: shelfId, type: 'cycle', countDate: TODAY, freeze: true })
    expect(draft).toMatchObject({ status: 'draft', freeze: true, lineCount: 0 })
    const started = await run<Count>('stock.start-count.v1', { id: draft.id })
    expect(started.status).toBe('in_progress')
    expect(line(started, a)).toMatchObject({ qtyExpected: '10.000', qtyCounted: null, locationPath: 'MRK/A' })
    // Henüz sayılmadan incelemeye alınamaz.
    await expect(run('stock.review-count.v1', { id: draft.id })).rejects.toThrow(/hiçbir satır sayılmadı/)
    const entered = await run<Count>('stock.save-count-entries.v1', {
      id: draft.id,
      entries: [
        { lineId: line(started, a).id, qtyCounted: '13' },
        { lineId: line(started, b).id, qtyCounted: '8' },
      ],
    })
    expect(line(entered, a).difference).toBe('3.000')
    expect(line(entered, b).difference).toBe('-2.000')
    await run('stock.review-count.v1', { id: draft.id })
    const done = await run<Count>('stock.validate-count.v1', { id: draft.id })
    expect(done).toMatchObject({ status: 'done', differenceCount: 2 })
    const [inMove] = await q<Move[]>('stock.list-moves.v1', { variantId: a })
    expect(inMove).toMatchObject({ qty: '3.000', value: '30.00', fromLocationPath: 'SANAL/SAYIM-FARKI', toLocationPath: 'MRK/A' })
    const [outMove] = await q<Move[]>('stock.list-moves.v1', { variantId: b })
    expect(outMove).toMatchObject({ qty: '2.000', value: '10.00', fromLocationPath: 'MRK/A', toLocationPath: 'SANAL/SAYIM-FARKI' })
    expect(await onHand(a)).toBe('13.000')
    expect(await onHand(b)).toBe('8.000')
    const outbox = await harness.drainOutbox()
    expect(outbox.dead).toBe(0)
    const diffs = await q<Array<{ countNumber: string; difference: string; value: string }>>('stock.report-count-differences.v1', {})
    expect(diffs.map((d) => [d.difference, d.value])).toEqual(
      expect.arrayContaining([
        ['3.000', '30.00'],
        ['-2.000', '-10.00'],
      ])
    )
    await expect(run('stock.cancel-count.v1', { id: draft.id })).rejects.toThrow(/tamamlandı durumunda/)
  })

  it('freeze sayımında lokasyona hareket engellenir; ürün sayımı yalnızca o ürünü durdurur (kural 11)', async () => {
    const a = await product('Pul')
    const other = await product('Rondela')
    await receive(a, '5', '1')
    const c = await run<Count>('stock.create-count.v1', { warehouseId, type: 'product', variantIds: [a], countDate: TODAY, freeze: true })
    await run('stock.start-count.v1', { id: c.id })
    await expect(receive(a, '1', '1')).rejects.toThrow(/sayımı sürüyor/)
    await receive(other, '1', '1')
    await run('stock.cancel-count.v1', { id: c.id })
    await receive(a, '1', '1')
    expect(await onHand(a)).toBe('6.000')
  })

  it('freeze yokken sayım başladıktan sonraki hareket farka girmez; listede olmayan ürün eklenir', async () => {
    const a = await product('Kalem')
    const lotted = await product('Boya', 'lot')
    await receive(a, '10', '2')
    const c = await run<Count>('stock.create-count.v1', { warehouseId, type: 'full', countDate: TODAY, freeze: false })
    const started = await run<Count>('stock.start-count.v1', { id: c.id })
    // Sayım sürerken 4 adet giriş: sayılan 10 olduğu için fark sıfırdır, giriş korunur.
    await receive(a, '4', '2')
    await expect(
      run('stock.save-count-entries.v1', { id: c.id, entries: [{ variantId: lotted, locationId: started.lines[0]!.id, qtyCounted: '1' }] })
    ).rejects.toThrow(/Geçersiz girdi/)
    const stockLocation = (await q<Array<{ id: string; path: string }>>('stock.list-locations.v1', {})).find((l) => l.path === 'MRK')!.id
    await expect(
      run('stock.save-count-entries.v1', { id: c.id, entries: [{ variantId: lotted, locationId: stockLocation, qtyCounted: '2' }] })
    ).rejects.toThrow(/Geçersiz girdi/)
    const entered = await run<Count>('stock.save-count-entries.v1', {
      id: c.id,
      entries: [
        { lineId: line(started, a).id, qtyCounted: '10' },
        { variantId: lotted, locationId: stockLocation, lotCode: 'B-1', qtyCounted: '2' },
      ],
    })
    expect(line(entered, lotted)).toMatchObject({ qtyExpected: '0.000', difference: '2.000', lotCode: 'B-1' })
    await run('stock.review-count.v1', { id: c.id })
    await run('stock.validate-count.v1', { id: c.id })
    expect(await onHand(a)).toBe('14.000')
    expect(await onHand(lotted)).toBe('2.000')
  })

  it('envanter raporu geçmiş tarih için hareketlerden hesaplanır; SKT raporu yaklaşan lotu gösterir', async () => {
    const v = await product('Süt', 'lot')
    await receive(v, '10', '3', { date: '2026-12-01', lots: [{ code: 'S-1', qty: '10', expiryDate: '2026-12-25' }] })
    await receive(v, '10', '5', { date: '2026-12-10', lots: [{ code: 'S-2', qty: '10', expiryDate: '2027-12-25' }] })
    type Report = { rows: Array<{ variantId: string; qty: string; value: string; unitCost: string }>; totalValue: string }
    const early = await q<Report>('stock.report-inventory.v1', { asOf: '2026-12-05' })
    expect(early.rows.find((r) => r.variantId === v)).toMatchObject({ qty: '10.000', value: '30.00', unitCost: '3.0000' })
    const later = await q<Report>('stock.report-inventory.v1', { asOf: '2026-12-19', warehouseId })
    expect(later.rows.find((r) => r.variantId === v)).toMatchObject({ qty: '20.000', value: '80.00' })
    const before = await q<Report>('stock.report-inventory.v1', { asOf: '2026-11-30' })
    expect(before.rows.find((r) => r.variantId === v)).toBeUndefined()
    const expiring = await q<Array<{ lotCode: string; variantId: string }>>('stock.report-expiry.v1', { withinDays: 30 })
    expect(expiring.filter((r) => r.variantId === v).map((r) => r.lotCode)).toEqual(['S-1'])
  })

  it('ekranlar: sayım formdan açılır, başlatılır, girilir ve doğrulanır; raporlar açılır', async () => {
    const v = await product('Silgi')
    await receive(v, '7', '1')
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    for (const path of ['/stock/counts', '/stock/counts/new', '/stock/reports/inventory', '/stock/reports/expiry', '/stock/reports/count-differences', '/stock/workspace'])
      expect((await client.get(path)).status, path).toBe(200)
    expect((await client.post('/stock/counts', { warehouseId, type: 'product', countDate: TODAY })).status).toBe(422)
    const created = await client.post('/stock/counts', { warehouseId, type: 'product', variantIds: v, countDate: TODAY, freeze: 'on' })
    expect(created.status).toBe(303)
    const url = created.headers.get('location')!.replace(/\?.*$/, '')
    const id = url.split('/').pop()!
    expect((await client.post(`${url}/start`, {})).status).toBe(303)
    const c = await q<Count>('stock.get-count.v1', { id })
    expect((await client.get(url)).status).toBe(200)
    expect((await client.post(`${url}/entries`, { [`counted_${c.lines[0]!.id}`]: '6' })).status).toBe(303)
    expect((await client.post(`${url}/review`, {})).status).toBe(303)
    expect((await client.post(`${url}/validate`, {})).status).toBe(303)
    expect((await q<Count>('stock.get-count.v1', { id })).status).toBe('done')
    expect(await onHand(v)).toBe('6.000')
  })
})
