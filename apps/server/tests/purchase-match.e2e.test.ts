/**
 * purchase modülü, dördüncü dilim (Modül Kitapçığı 15): satıcı faturası (finance.invoice-posted.v1)
 * ile üçlü eşleştirme, fiyat ve miktar toleransı (iş kuralı 6, kabul 3 ve 4), kabul edilen fiyat
 * farkıyla stok maliyetinin düzeltilmesi (stock AdjustReceiptCost), fatura iptali, raporlar ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Transfer {
  id: string
  status: string
  lines: Array<{ id: string }>
}
interface Order {
  id: string
  number: string
  status: string
  version: number
  receiptStatus: string
  billStatus: string
  lines: Array<{ id: string; qtyReceived: string; qtyBilled: string }>
}
interface Exception {
  id: string
  type: string
  status: string
  version: number
  expected: string
  actual: string
  billNo: string
}

describe('Satın alma · üçlü eşleştirme (stock kurulu)', () => {
  let harness: HttpHarness
  let companyId: string
  let supplier: string
  let taxGroupId: string
  let seq = 0

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const get = (id: string) => q<Order>('purchase.get-order.v1', { id })
  const event = (name: string, payload: unknown) =>
    harness.deliverEvent(name, payload, companyId, `01EVT${String(++seq).padStart(21, '0')}`)
  const bill = (no: string, o: Order, qty: string, unitPrice?: string, rate?: string) =>
    event('finance.invoice-posted.v1', {
      invoiceId: `01BILL${no.padStart(20, '0')}`,
      invoiceNo: `AF-${no}`,
      ...(rate ? { rate } : {}),
      lines: [{ sourceType: 'purchase.order', sourceId: o.id, sourceLineId: o.lines[0]!.id, qty, ...(unitPrice ? { unitPrice } : {}) }],
    })
  const exceptions = (orderId: string) => q<Exception[]>('purchase.list-match-exceptions.v1', { orderId })
  const product = async (code: string) => {
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code,
      name: code,
      type: 'stockable',
      uomCode: 'C62',
      taxGroupId,
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    return p.variants[0]!.id
  }
  const receivedOrder = async (variantId: string, ordered: string, received: string) => {
    const draft = await run<Order>('purchase.create-order.v1', {
      supplierId: supplier,
      orderDate: '2026-12-01',
      expectedDate: '2026-12-05',
      lines: [{ variantId, qty: ordered, unitPrice: '10' }],
    })
    const o = await run<Order>('purchase.confirm-order.v1', { id: draft.id, version: draft.version })
    const [t] = await q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'purchase.order', id: o.id })
    await run('stock.validate-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qtyDone: received }] })
    expect((await harness.drainOutbox()).dead).toBe(0)
    return get(o.id)
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'stock', 'purchase'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    await run('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })
    const taxes = await q<
      Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>
    >('base.list-taxes.v1', {})
    const vat20 = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'sale' && t.rate.numerator * 5 === t.rate.denominator)!
    taxGroupId = (await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV20', name: 'KDV %20', saleTaxIds: [vat20.id], purchaseTaxIds: [vat20.id] })).id
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    supplier = (
      await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Tedarik Metal A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId, roles: ['supplier'] })
    ).id
    const s = await q<Record<string, unknown>>('purchase.get-settings.v1', {})
    await run('purchase.update-settings.v1', { ...s, priceTolerancePercent: '2' })
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('100 sipariş, 60 kabul, 60 fatura: kabul kısmi, faturalanan 60; fazla fatura miktar farkı açar, iptal geri alır (kabul 3)', async () => {
    const v = await product('MAT-A')
    const o = await receivedOrder(v, '100', '60')
    await bill('1', o, '60', '10')
    let now = await get(o.id)
    expect(now.receiptStatus).toBe('partial')
    expect(now.lines[0]).toMatchObject({ qtyReceived: '60', qtyBilled: '60' })
    expect(await exceptions(o.id)).toEqual([])

    // Kabul politikası: kabul edilenden fazla faturalanan miktar farkı açar.
    await bill('2', o, '10', '10')
    now = await get(o.id)
    expect(now.lines[0]!.qtyBilled).toBe('70')
    const [qtyEx] = await exceptions(o.id)
    expect(qtyEx).toMatchObject({ type: 'qty', status: 'open', expected: '60', actual: '70', billNo: 'AF-2' })

    await event('finance.invoice-cancelled.v1', { invoiceId: `01BILL${'2'.padStart(20, '0')}`, invoiceNo: 'AF-2' })
    now = await get(o.id)
    expect(now.lines[0]!.qtyBilled).toBe('60')
    expect((await exceptions(o.id))[0]).toMatchObject({ status: 'void' })
  })

  it('sipariş 10,00, fatura 10,40, tolerans %2: fark açılır; kabul edilince stok maliyeti düzeltilir (kabul 4)', async () => {
    const v = await product('MAT-B')
    const o = await receivedOrder(v, '100', '100')
    // 40 adet tüketilir: fark bu kısım için maliyet farkına, eldeki 60 için stok değerine yazılır.
    const out = await run<{ transfer: Transfer }>('stock.create-delivery-order.v1', {
      source: { type: 'test.order', id: 'T-1', no: 'T-1' },
      date: '2026-12-10',
      lines: [{ sourceLineId: 'TL-1', variantId: v, qty: '40' }],
    })
    await run('stock.validate-transfer.v1', { id: out.transfer.id })
    await harness.drainOutbox()

    // Tolerans içindeki fark (%1,5) otomatik kabul edilir ve faturanın kapsadığı 50 adedin maliyetine yansır.
    await bill('3', o, '50', '10.15')
    expect(await exceptions(o.id)).toEqual([])
    expect((await q<{ unitCost: string }>('stock.get-unit-cost.v1', { variantId: v })).unitCost).toBe('10.0750')
    await bill('4', o, '50', '10.40')
    const [ex] = await exceptions(o.id)
    expect(ex).toMatchObject({ type: 'price', status: 'open', expected: '10.0000', actual: '10.4000' })
    expect((await q<{ unitCost: string }>('stock.get-unit-cost.v1', { variantId: v })).unitCost).toBe('10.0750')

    await expect(run('purchase.resolve-match-exception.v1', { id: ex!.id, version: ex!.version, decision: 'reject' })).rejects.toThrow(/Geçersiz girdi/)
    const resolved = await run<Exception>('purchase.resolve-match-exception.v1', { id: ex!.id, version: ex!.version, decision: 'accept', note: 'Hammadde zammı' })
    expect(resolved.status).toBe('accepted')
    // Fatura 100 kabulün son 50'sini kapsar: fark yalnızca bu 50 için yazılır; iki faturanın ortalaması 10,275'tir.
    expect((await harness.drainOutbox()).dead).toBe(0)
    expect((await q<{ unitCost: string }>('stock.get-unit-cost.v1', { variantId: v })).unitCost).toBe('10.2750')
    const valuations = await q<{ totals: Array<{ accountRole: string; value: string }> }>('stock.list-valuations.v1', {})
    expect(valuations.totals.find((t) => t.accountRole === 'variance')?.value).toBe('11.00')
    await expect(run('purchase.resolve-match-exception.v1', { id: ex!.id, version: resolved.version, decision: 'reject', note: 'x' })).rejects.toThrow(/açık/)
    // Kabul ve fatura tamam: sipariş tamamlandı (finance kurulu değil, kabul tamamı yeter).
    expect((await get(o.id)).status).toBe('done')
  })

  it('dövizli siparişte fatura kuru farklıysa malın maliyeti fatura kuruna çekilir, fatura iptal edilince geri alınır (ADR-0070)', async () => {
    const v = await product('MAT-D')
    for (const type of ['buying', 'selling']) await run('base.set-currency-rate.v1', { currencyCode: 'EUR', date: '2026-12-01', type, rate: '40' })
    const draft = await run<Order>('purchase.create-order.v1', { supplierId: supplier, currencyCode: 'EUR', orderDate: '2026-12-01', expectedDate: '2026-12-05', lines: [{ variantId: v, qty: '10', unitPrice: '10' }] })
    const o = await run<Order>('purchase.confirm-order.v1', { id: draft.id, version: draft.version })
    const [t] = await q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'purchase.order', id: o.id })
    await run('stock.validate-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qtyDone: '10' }] })
    await harness.drainOutbox()
    const cost = async () => (await q<{ unitCost: string }>('stock.get-unit-cost.v1', { variantId: v })).unitCost
    expect(await cost()).toBe('400.0000')
    await bill('5', o, '4', '10', '42')
    // 4 adet × 20 TL kur farkı, 10 adedin ortalamasına yayılır.
    expect(await cost()).toBe('408.0000')
    await event('finance.invoice-cancelled.v1', { invoiceId: `01BILL${'5'.padStart(20, '0')}`, invoiceNo: 'AF-5' })
    expect(await cost()).toBe('400.0000')
    await bill('6', o, '10', '10', '42')
    expect(await cost()).toBe('420.0000')
    expect(await exceptions(o.id)).toEqual([])
    expect((await harness.drainOutbox()).dead).toBe(0)
  })

  it('raporlar ve ekranlar: eşleştirme farkları, raporlar ve çalışma alanı', async () => {
    const report = await q<{ bySupplier: Array<{ orderCount: number }>; exceptions: Record<string, number>; priceChanges: unknown[]; openOrders: Array<{ late: boolean }> }>(
      'purchase.get-report.v1',
      { from: '2026-11-01', to: '2026-12-31' }
    )
    expect(report.bySupplier[0]!.orderCount).toBe(3)
    expect(report.exceptions).toMatchObject({ accepted: 1, void: 1 })
    expect(report.priceChanges).toHaveLength(3)
    expect(report.openOrders.some((o) => o.late)).toBe(true)

    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    for (const path of ['/purchase/match-exceptions', '/purchase/match-exceptions?status=all', '/purchase/reports', '/purchase/reports?from=2026-11-01&to=2026-12-31', '/purchase/workspace']) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toContain('@!component')
    }
    expect((await client.request('GET', '/purchase/match-exceptions?status=all')).text).toContain('AF-4')
    expect((await client.request('GET', '/purchase/reports')).text).toContain('Fiyat değişim analizi')
  })
})
