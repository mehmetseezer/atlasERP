/**
 * Mal sahibi (ADR-0074): carinin emanet malı depoda durur ama şirketin stok değerine, satılabilir miktarına ve sevk
 * emirlerine karışmaz; sahibi kendi malından fazlasını alamaz.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CookieClient, startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const DATE = '2026-12-19'

interface Transfer {
  id: string
  status: string
  version: number
  ownerId: string | null
  lines: Array<{ id: string; qtyDemand: string; qtyDone: string }>
}
interface Quant {
  locationId: string
  ownerId: string | null
  qty: string
}

describe('Stok · mal sahibi', () => {
  let harness: HttpHarness
  let companyId: string
  let warehouseId: string
  let taxGroupId: string
  let ownerId: string
  let otherId: string
  let variantId: string

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const receive = async (qty: string, owner?: string, unitCost?: string) => {
    const t = await run<Transfer>('stock.create-transfer.v1', {
      type: 'receipt',
      warehouseId,
      scheduledDate: DATE,
      ...(owner ? { ownerId: owner } : {}),
      lines: [{ variantId, qty, ...(unitCost ? { unitCost } : {}) }],
    })
    await run('stock.confirm-transfer.v1', { id: t.id })
    return run<{ transfer?: Transfer } & Transfer>('stock.validate-transfer.v1', { id: t.id })
  }
  const deliver = (id: string, qty: string, owner?: string) =>
    run<{ transfer: Transfer }>('stock.create-delivery-order.v1', {
      source: { type: 'test.order', id, no: id },
      warehouseId,
      date: DATE,
      ...(owner ? { ownerId: owner } : {}),
      lines: [{ sourceLineId: '1', variantId, qty }],
    })
  const quants = (owner?: string) => q<Quant[]>('stock.list-quants.v1', { variantId, ...(owner ? { owner } : {}) })
  const inStock = async (owner: string) => (await quants(owner)).filter((r) => !r.qty.startsWith('-')).map((r) => r.qty)
  const available = async () => (await q<{ available: string }>('stock.get-availability.v1', { variantId })).available
  const value = async () => (await q<{ totalValue: string }>('stock.report-inventory.v1', {})).totalValue

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Lojistik A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    warehouseId = (await run<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    taxGroupId = (await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV0', name: 'Vergisiz', saleTaxIds: [], purchaseTaxIds: [] })).id
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    const partner = async (name: string, taxNumber: string) =>
      (await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'TR', taxNumber, taxOfficeId, roles: ['customer'] })).id
    ownerId = await partner('Delta Gıda A.Ş.', '1234567808')
    otherId = await partner('Epsilon Tekstil A.Ş.', '1111111114')
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name: 'Koli', type: 'stockable', uomCode: 'C62', taxGroupId })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('emanet mal stok değerine ve satılabilir miktara girmez', async () => {
    await receive('10', undefined, '5')
    const [was, worth] = [await available(), await value()]
    await receive('40', ownerId, '99')
    expect(await available()).toBe(was)
    expect(await value()).toBe(worth)
    expect(await inStock('own')).toEqual(['10.000'])
    expect(await inStock('partners')).toEqual(['40.000'])
    expect(await inStock(ownerId)).toEqual(['40.000'])
    expect(await inStock(otherId)).toEqual([])
  })

  it('kendi sevkimiz emanet maldan, sahibin sevki bizim maldan karşılanmaz', async () => {
    const ours = await deliver('S1', '15')
    expect(ours.transfer.status).toBe('waiting')
    const theirs = await deliver('S2', '45', ownerId)
    expect(theirs.transfer).toMatchObject({ status: 'waiting', ownerId })
    await expect(run('stock.validate-transfer.v1', { id: theirs.transfer.id, lines: [{ lineId: theirs.transfer.lines[0]!.id, qtyDone: '45' }] })).rejects.toThrow()
    for (const id of ['S1', 'S2']) await run('stock.cancel-transfer-by-source.v1', { source: { type: 'test.order', id } })

    const worth = await value()
    const out = await deliver('S3', '30', ownerId)
    expect(out.transfer.status).toBe('ready')
    await run('stock.validate-transfer.v1', { id: out.transfer.id })
    expect(await inStock(ownerId)).toEqual(['10.000'])
    expect(await inStock('own')).toEqual(['10.000'])
    expect(await value()).toBe(worth)
  })

  it('bir carinin malı başka cariye sevk edilemez; olmayan cari sahip olamaz', async () => {
    expect((await deliver('S4', '1', otherId)).transfer.status).toBe('waiting')
    await expect(
      run('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: DATE, ownerId: '01HZZZZZZZZZZZZZZZZZZZZZZZ', lines: [{ variantId, qty: '1' }] })
    ).rejects.toThrow()
  })

  it('sayımda her sahibin malı ayrı satırdır; emanet malın farkı değere yansımaz', async () => {
    const worth = await value()
    const c = await run<{ id: string }>('stock.create-count.v1', { warehouseId, type: 'product', variantIds: [variantId], countDate: DATE })
    const started = await run<{ lines: Array<{ id: string; ownerId: string | null; qtyExpected: string }> }>('stock.start-count.v1', { id: c.id })
    expect(started.lines.map((l) => [l.ownerId, l.qtyExpected]).sort()).toEqual([[null, '10.000'], [ownerId, '10.000']].sort())
    await run('stock.save-count-entries.v1', { id: c.id, entries: started.lines.map((l) => ({ lineId: l.id, qtyCounted: l.ownerId ? '8' : '10' })) })
    await run('stock.review-count.v1', { id: c.id })
    await run('stock.validate-count.v1', { id: c.id })
    expect(await inStock(ownerId)).toEqual(['8.000'])
    expect(await value()).toBe(worth)
    expect(await run('stock.check-consistency.v1', {})).toMatchObject({ differences: [] })
  })

  it('ekranlar sahibi gösterir ve taslak düzenlenince sahip korunur', async () => {
    const web = new CookieClient(harness.baseUrl)
    await web.login(ADMIN.email, ADMIN.password)
    const all = (await web.get('/stock/quants')).text
    expect(all).toContain('Delta Gıda A.Ş.')
    expect((await web.get('/stock/quants?owner=own')).text).not.toContain('Delta Gıda A.Ş.')
    for (const path of ['moves', 'receipts']) expect((await web.get(`/stock/${path}`)).text).toContain('Delta Gıda A.Ş.')
    const draft = await run<Transfer>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: DATE, ownerId, lines: [{ variantId, qty: '1' }] })
    const form = (await web.get(`/stock/transfers/${draft.id}`)).text
    expect(form).toContain('name="ownerId"')
    expect(form).toContain(ownerId)
    // Satır eklemek başlığı yeniden yazar; sahip düşmemeli.
    await web.post(`/stock/transfers/${draft.id}/lines`, { variantId, qty: '2' })
    expect(await q<Transfer>('stock.get-transfer.v1', { id: draft.id })).toMatchObject({ ownerId, lines: [{}, {}] })
  })
})
