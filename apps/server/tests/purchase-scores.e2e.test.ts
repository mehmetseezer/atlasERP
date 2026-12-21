/**
 * purchase modülü, yedinci dilim (Modül Kitapçığı 15.1, 15.4 purchase_supplier_scores; quality 28 iş
 * kuralı 8): zamanında teslim, iade oranı, fatura fiyat sapması ve quality'den gelen red oranı
 * tedarikçi × ay okuma modelinde tutulur; liste, kart ve yeniden hesaplama.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Order {
  id: string
  version: number
  lines: Array<{ id: string }>
}
interface Transfer {
  id: string
  lines: Array<{ id: string }>
}
interface Score {
  supplierId: string
  period: string
  receiptsMeasured: number
  receiptsOnTime: number
  onTimeRate: string
  qtyReceived: string
  qtyReturned: string
  returnRate: string
  qualityRejectRate: string
  billsMeasured: number
  priceVariance: string
}

describe('Satın alma · tedarikçi değerlendirme', () => {
  let harness: HttpHarness
  let companyId: string
  let supplier: string
  let variantId: string
  let seq = 0
  const period = new Date().toISOString().slice(0, 7)
  const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const q = <T>(name: string, input: unknown) => harness.query<T>(name, input, companyId)
  const event = (name: string, payload: unknown) =>
    harness.deliverEvent(name, payload, companyId, `01EVT${String(++seq).padStart(21, '0')}`)
  const card = () =>
    q<{ total: Score; periods: Score[] }>('purchase.get-supplier-scorecard.v1', { supplierId: supplier })

  /** Onaylanan siparişin mal kabul emri stokta doğrulanır. */
  const received = async (expectedDate: string, qty: string) => {
    const draft = await run<Order>('purchase.create-order.v1', {
      supplierId: supplier,
      orderDate: shift(-10),
      expectedDate,
      lines: [{ variantId, qty, unitPrice: '10' }],
    })
    const o = await run<Order>('purchase.confirm-order.v1', { id: draft.id, version: draft.version })
    const [t] = await q<Transfer[]>('stock.list-transfers-by-source.v1', { type: 'purchase.order', id: o.id })
    await run('stock.validate-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qtyDone: qty }] })
    expect((await harness.drainOutbox()).dead).toBe(0)
    return o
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
      Array<{
        id: string
        type: string
        scope: string
        isActive: boolean
        rate: { numerator: number; denominator: number }
      }>
    >('base.list-taxes.v1', {})
    const vat20 = taxes.find(
      (t) => t.type === 'vat' && t.isActive && t.scope !== 'sale' && t.rate.numerator * 5 === t.rate.denominator
    )!
    const taxGroupId = (
      await run<{ id: string }>('product.create-tax-group.v1', {
        code: 'KDV20',
        name: 'KDV %20',
        saleTaxIds: [vat20.id],
        purchaseTaxIds: [vat20.id],
      })
    ).id
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'SAC-01',
      name: 'Sac Levha',
      type: 'stockable',
      uomCode: 'C62',
      taxGroupId,
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    supplier = (
      await run<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company',
        name: 'Levha Metal A.Ş.',
        countryCode: 'TR',
        taxNumber: '1234567808',
        taxOfficeId,
        roles: ['supplier'],
      })
    ).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('zamanında teslim, iade oranı ve fatura fiyat sapması dönem bazında hesaplanır', async () => {
    const onTime = await received(shift(5), '60')
    await received(shift(-1), '40')
    let c = await card()
    expect(c.periods).toHaveLength(1)
    expect(c.periods[0]).toMatchObject({
      period,
      receiptsMeasured: 2,
      receiptsOnTime: 1,
      onTimeRate: '50.0',
      qtyReceived: '100',
    })

    // Kabul edilen 100'ün 3'ü iade: %3,0
    const ret = await run<{ id: string; version: number }>('purchase.create-return.v1', {
      orderId: onTime.id,
      reason: 'Hasarlı',
      lines: [{ orderLineId: onTime.lines[0]!.id, qty: '3' }],
    })
    await run('purchase.confirm-return.v1', { id: ret.id, version: ret.version })
    c = await card()
    expect(c.periods[0]).toMatchObject({ qtyReturned: '3', returnRate: '3.0' })

    // Sipariş 10,00; faturalar 10,40 (+%4) ve 9,90 (−%1) → ortalama +%1,5
    const bill = (no: string, unitPrice: string, qty: string) =>
      event('finance.invoice-posted.v1', {
        invoiceId: `01BILL${no.padStart(20, '0')}`,
        invoiceNo: `AF-${no}`,
        lines: [
          { sourceType: 'purchase.order', sourceId: onTime.id, sourceLineId: onTime.lines[0]!.id, qty, unitPrice },
        ],
      })
    await bill('1', '10.40', '30')
    await bill('2', '9.90', '30')
    c = await card()
    expect(c.periods[0]).toMatchObject({ billsMeasured: 2, priceVariance: '1.5' })
    // Fatura iptal edilince sapma yeniden hesaplanır.
    await event('finance.invoice-cancelled.v1', { invoiceId: `01BILL${'1'.padStart(20, '0')}`, invoiceNo: 'AF-1' })
    c = await card()
    expect(c.periods[0]).toMatchObject({ billsMeasured: 1, priceVariance: '-1.0' })
  })

  it('quality red oranı olaydan gelir, yeniden hesaplamada korunur; liste ve ekranlar', async () => {
    await event('quality.supplier-score-updated.v1', {
      supplierId: supplier,
      period,
      qtyInspected: '80',
      qtyRejected: '2',
    })
    let c = await card()
    expect(c.periods[0]!.qualityRejectRate).toBe('2.5')
    expect(c.total).toMatchObject({ onTimeRate: '50.0', qualityRejectRate: '2.5' })

    const rebuilt = await run<{ periods: number }>('purchase.rebuild-supplier-scores.v1', {})
    expect(rebuilt.periods).toBeGreaterThanOrEqual(1)
    c = await card()
    expect(c.periods[0]).toMatchObject({ qualityRejectRate: '2.5', onTimeRate: '50.0', returnRate: '3.0' })

    const list = await q<Score[]>('purchase.list-supplier-scores.v1', {})
    expect(list.find((s) => s.supplierId === supplier)).toMatchObject({ onTimeRate: '50.0', priceVariance: '-1.0' })
    await expect(q('purchase.list-supplier-scores.v1', { from: '2026-13' })).rejects.toThrow(/Geçersiz girdi/)

    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    for (const path of ['/purchase/supplier-scores', `/purchase/supplier-scores/${supplier}`]) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toContain('@!component')
      expect(res.text, path).toContain('%50,0')
    }
    const rebuild = await client.request('POST', '/purchase/supplier-scores/rebuild', {
      form: { _csrf: client.csrfToken },
    })
    expect(rebuild.status).toBe(303)
  })
})
