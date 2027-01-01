/**
 * stock modülü, üçüncü dilim (Modül Kitapçığı stock): rezervasyon ve FEFO (kabul 5), üst modül
 * komutlarında aynı kaynak için tek emir (kabul 7) ve sales ile uçtan uca sevk/iade akışı.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Transfer {
  id: string
  number: string
  status: string
  type: string
  version: number
  lines: Array<{ id: string; qtyDemand: string; qtyDone: string; lots: Array<{ code: string; qty: string }> }>
}
interface OrderResult {
  transfer: Transfer | null
  skippedLineIds: string[]
  existing: boolean
}
interface Availability {
  onHand: string
  reserved: string
  blocked: string
  available: string
}
interface Order {
  id: string
  number: string
  status: string
  version: number
  deliveryStatus: string
  lines: Array<{ id: string; qtyDelivered: string }>
}

describe('Stok · rezervasyon ve üst modül emirleri', () => {
  let harness: HttpHarness
  let companyId: string
  let warehouseId: string
  let customerId: string
  let taxGroupId: string

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const product = async (name: string, over: Record<string, unknown> = {}) => {
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      name,
      type: 'stockable',
      uomCode: 'C62',
      taxGroupId,
      ...over,
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const receive = async (variantId: string, qty: string, lots?: unknown[]) => {
    const t = await run<Transfer>('stock.create-transfer.v1', {
      type: 'receipt',
      warehouseId,
      scheduledDate: '2026-12-19',
      lines: [{ variantId, qty, unitCost: '10' }],
    })
    await run('stock.confirm-transfer.v1', { id: t.id })
    await run('stock.validate-transfer.v1', {
      id: t.id,
      ...(lots ? { lines: [{ lineId: t.lines[0]!.id, qtyDone: qty, lots }] } : {}),
    })
  }
  const avail = (variantId: string) => q<Availability>('stock.get-availability.v1', { variantId })
  const order = async (lines: unknown[]) =>
    run<Order>('sales.confirm-order.v1', await (async () => {
      const o = await run<Order>('sales.create-order.v1', { customerId, documentDate: '2026-12-19', lines })
      return { id: o.id, version: o.version }
    })())
  const bySource = (type: string, id: string) => q<Transfer[]>('stock.list-transfers-by-source.v1', { type, id })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'stock'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    warehouseId = (await run<{ id: string }>('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })).id
    const taxes = await q<Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>>(
      'base.list-taxes.v1',
      {}
    )
    const vat20 = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase' && t.rate.numerator * 5 === t.rate.denominator)!
    taxGroupId = (await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat20.id], purchaseTaxIds: [vat20.id] })).id
    const list = await run<{ id: string }>('product.create-pricelist.v1', { code: 'GENEL', name: 'Genel', currencyCode: 'TRY', isDefault: true, priority: 50 })
    await run('product.save-pricelist-item.v1', { pricelistId: list.id, appliesTo: 'all', price: '100' })
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    customerId = (
      await run<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company',
        name: 'Delta Gıda A.Ş.',
        countryCode: 'TR',
        taxNumber: '1234567808',
        taxOfficeId,
        roles: ['customer'],
      })
    ).id
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('FEFO: son kullanma tarihi en yakın lot rezerve edilir, tarihi geçmiş lot rezerve edilmez (kabul 5)', async () => {
    const s = await q<Record<string, unknown>>('stock.get-settings.v1', {})
    await run('stock.update-settings.v1', { ...s, fefo: true })
    const v = await product('Yoğurt', { tracking: 'lot' })
    await receive(v, '5', [{ code: 'L-ESKI', qty: '5', expiryDate: '2026-01-01' }])
    await receive(v, '5', [{ code: 'L-GEC', qty: '5', expiryDate: '2027-06-01' }])
    await receive(v, '5', [{ code: 'L-YAKIN', qty: '5', expiryDate: '2027-01-15' }])
    const r = await run<OrderResult>('stock.create-delivery-order.v1', {
      source: { type: 'test.order', id: 'T-1', no: 'T-1' },
      date: '2026-12-19',
      lines: [{ sourceLineId: 'TL-1', variantId: v, qty: '7' }],
    })
    expect(r.transfer!.status).toBe('ready')
    expect((await avail(v)).reserved).toBe('7.000')
    const done = await run<{ transfer: Transfer }>('stock.validate-transfer.v1', { id: r.transfer!.id })
    expect(done.transfer.lines[0]!.lots).toEqual([
      { code: 'L-YAKIN', qty: '5.000' },
      { code: 'L-GEC', qty: '2.000' },
    ])
    expect((await avail(v)).reserved).toBe('0.000')
  })

  it('aynı kaynak için ikinci komut yeni emir açmaz, var olanı döner (kabul 7)', async () => {
    const v = await product('Çay')
    await receive(v, '10')
    const input = { source: { type: 'test.order', id: 'T-2', no: 'T-2' }, date: '2026-12-19', lines: [{ sourceLineId: 'TL-2', variantId: v, qty: '3' }] }
    const first = await run<OrderResult>('stock.create-delivery-order.v1', input)
    const second = await run<OrderResult>('stock.create-delivery-order.v1', input)
    expect(first.existing).toBe(false)
    expect(second).toMatchObject({ existing: true, transfer: { id: first.transfer!.id } })
    expect(await bySource('test.order', 'T-2')).toHaveLength(1)
    expect((await avail(v)).reserved).toBe('3.000')
    expect(await run('stock.cancel-transfer-by-source.v1', { source: { type: 'test.order', id: 'T-2' } })).toEqual({ cancelled: 1, completed: 0 })
    expect((await avail(v)).reserved).toBe('0.000')
  })

  it('satış onayı sevk emri açar; kısmi doğrulama siparişe işlenir, backorder açılır', async () => {
    const v = await product('Su 0,5 L')
    const service = await product('Montaj', { type: 'service' })
    await receive(v, '20')
    const o = await order([
      { variantId: v, qty: '10' },
      { variantId: service, qty: '1' },
    ])
    expect(o.status).toBe('confirmed')
    const [t] = await bySource('sales.order', o.id)
    expect(t).toMatchObject({ type: 'delivery', status: 'ready' })
    expect(t!.lines).toHaveLength(1)
    expect((await avail(v)).available).toBe('10.000')
    // Hizmet satırı sevk adımı olmadan sevk edilmiş sayılır.
    let current = await q<Order>('sales.get-order.v1', { id: o.id })
    expect(current.lines.map((l) => l.qtyDelivered)).toEqual(['0', '1'])
    await run('stock.validate-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qtyDone: '6' }] })
    expect((await harness.drainOutbox()).dead).toBe(0)
    current = await q<Order>('sales.get-order.v1', { id: o.id })
    expect(current.lines[0]!.qtyDelivered).toBe('6')
    expect(current.deliveryStatus).toBe('partial')
    const after = await bySource('sales.order', o.id)
    expect(after.map((x) => x.status)).toEqual(['done', 'ready'])
    expect((await avail(v)).reserved).toBe('4.000')
  })

  it('sipariş iptali açık sevk emrini iptal eder ve rezervasyonu çözer', async () => {
    const v = await product('Kahve')
    await receive(v, '5')
    const o = await order([{ variantId: v, qty: '2' }])
    expect((await avail(v)).reserved).toBe('2.000')
    await run('sales.cancel-order.v1', { id: o.id, version: o.version, reason: 'Müşteri vazgeçti' })
    expect((await bySource('sales.order', o.id)).map((t) => t.status)).toEqual(['cancelled'])
    expect((await avail(v)).reserved).toBe('0.000')
  })

  it('iade onayı müşteri iadesi girişi açar; hasarlı mal karantinaya girer', async () => {
    const v = await product('Bardak')
    await receive(v, '10')
    const o = await order([{ variantId: v, qty: '4' }])
    const [t] = await bySource('sales.order', o.id)
    await run('stock.validate-transfer.v1', { id: t!.id })
    await harness.drainOutbox()
    const draft = await run<{ id: string; version: number }>('sales.create-return.v1', {
      orderId: o.id,
      lines: [{ orderLineId: o.lines[0]!.id, qty: '1', condition: 'damaged' }],
    })
    await run('sales.confirm-return.v1', { id: draft.id, version: draft.version })
    const [ret] = await bySource('sales.return', draft.id)
    expect(ret).toMatchObject({ type: 'return_in', status: 'ready' })
    await run('stock.validate-transfer.v1', { id: ret!.id })
    const quants = await q<Array<{ locationPath: string; qty: string }>>('stock.list-quants.v1', { variantId: v })
    expect(quants.find((x) => x.locationPath === 'MRK/KARANTINA')?.qty).toBe('1.000')
    expect(await avail(v)).toMatchObject({ onHand: '7.000', blocked: '1.000', available: '6.000' })
  })
})
