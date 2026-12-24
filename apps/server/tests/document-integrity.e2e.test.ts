/**
 * Belgeler arası tutarlılık (genel denetim bulguları): onay talebi geri çekilince taslağa dönüş,
 * iskonto ve tutar onayının sırası, liste fiyatı altına inme, döviz çevrimi, faturalanabilir miktar,
 * kapatılan siparişin sevk emri, kredi riskinde kalan kısım, çift tedarikçi faturası ve fatura adresi.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const ORDER_PERMISSIONS = [
  'sales.order.read',
  'sales.order.read-all',
  'sales.order.create',
  'sales.order.update',
  'sales.order.confirm',
  'sales.order.cancel',
  'sales.order.override-price',
  'base.approval.read',
  'contacts.partner.read',
  'product.product.read',
  'product.pricelist.read',
  'stock.transfer.read',
  'stock.order.request',
  'finance.ledger.read',
  'finance.invoice.read',
  'finance.invoice.create',
  'finance.invoice.post',
  'purchase.order.read',
  'purchase.order.read-all',
  'purchase.order.create',
  'purchase.order.confirm',
  'purchase.requisition.read',
  'purchase.requisition.create',
  'purchase.requisition.submit',
]

interface Doc {
  id: string
  number: string
  status: string
  version: number
  approvalReason: string
  lines: Array<{ id: string; unitPrice: string; listPrice: string | null; qtyDelivered: string; qtyInvoiced: string }>
}
interface Invoice {
  id: string
  number: string
  status: string
  version: number
  lines: Array<{
    description: string
    qty: string
    unitPrice: string
    taxIds: string[]
    source: { module: string; type: string; id: string; lineId: string } | null
  }>
}
interface Request {
  id: string
  documentType: string
  documentNo: string
  requestedBy: string
}
interface Transfer {
  id: string
  status: string
  lines: Array<{ id: string }>
}

describe('Belgeler arası tutarlılık', () => {
  let harness: HttpHarness
  let companyId: string
  let variantId: string
  let supplier: string
  let clerk: string
  let manager: string
  let serial = 100000000

  const run = <T = Doc>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const drain = async () => expect((await harness.drainOutbox()).dead).toBe(0)
  const bare = async (name: string, role = 'customer') =>
    (
      await run<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company',
        name,
        countryCode: 'DE',
        foreignTaxId: `DE${++serial}`,
        roles: [role],
      })
    ).id
  const customer = async (name: string) => withInvoiceAddress(harness, companyId, await bare(name))
  const getOrder = (id: string) => q<Doc>('sales.get-order.v1', { id })
  const order = (
    customerId: string,
    line: Record<string, unknown> = {},
    over: Record<string, unknown> = {},
    as?: string
  ) =>
    run(
      'sales.create-order.v1',
      { customerId, lines: [{ variantId, qty: '10', unitPrice: '100', ...line }], ...over },
      as
    )
  const confirm = async (id: string, as?: string) =>
    run('sales.confirm-order.v1', { id, version: (await getOrder(id)).version }, as)
  const confirmed = async (
    customerId: string,
    line: Record<string, unknown> = {},
    over: Record<string, unknown> = {}
  ) => confirm((await order(customerId, line, over)).id)
  const openTransfers = async (type: string, id: string) =>
    (await q<Transfer[]>('stock.list-transfers-by-source.v1', { type, id })).filter(
      (t) => t.status !== 'done' && t.status !== 'cancelled'
    )
  const move = async (type: string, id: string, qtyDone: string) => {
    const [t] = await openTransfers(type, id)
    await run('stock.validate-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qtyDone }] })
    await drain()
  }
  const invoiceOf = async (orderId: string) => {
    const { invoiceId } = await run<{ invoiceId: string }>('sales.invoice-order.v1', {
      id: orderId,
      version: (await getOrder(orderId)).version,
    })
    return q<Invoice>('finance.get-invoice.v1', { id: invoiceId })
  }
  const setQuantities = async (invoice: Invoice, quantities: string[]) => {
    const l = invoice.lines[0]!
    return run<Invoice>('finance.save-invoice-lines.v1', {
      id: invoice.id,
      version: invoice.version,
      lines: quantities.map((qty) => ({
        description: l.description,
        qty,
        unitPrice: l.unitPrice,
        taxIds: l.taxIds,
        source: l.source,
      })),
    })
  }
  const post = async (id: string) => {
    const { version } = await q<Invoice>('finance.get-invoice.v1', { id })
    const r = await run<Invoice>('finance.post-invoice.v1', { id, version })
    await drain()
    return r
  }
  const pending = async (documentNo?: string) =>
    (await q<Request[]>('base.list-approval-requests.v1', { scope: 'mine', status: 'pending' }, clerk)).filter(
      (r) => !documentNo || r.documentNo === documentNo
    )
  const withdraw = async (id: string) => {
    await run('base.withdraw-approval.v1', { id }, clerk)
    await drain()
  }
  const approve = async (id: string) => {
    await run('base.approve-request.v1', { id }, manager)
    await drain()
  }
  const rule = (documentType: string, minAmount?: string) =>
    run('base.create-approval-rule.v1', {
      name: documentType,
      documentType,
      priority: 10,
      ...(minAmount ? { minAmount, currency: 'TRY' } : {}),
      steps: [{ approverType: 'user', approverId: manager }],
    })

  beforeAll(async () => {
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'product', 'stock', 'sales', 'purchase', 'finance'],
    })
    ;({ companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    }))
    const taxes = await q<
      Array<{
        id: string
        type: string
        scope: string
        isActive: boolean
        rate: { numerator: number; denominator: number }
      }>
    >('base.list-taxes.v1', {})
    const vat = taxes.find(
      (t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator
    )!.id
    const group = await run('product.create-tax-group.v1', {
      code: 'KDV20',
      name: 'KDV %20',
      saleTaxIds: [vat],
      purchaseTaxIds: [vat],
    })
    const p = await run<Doc & { variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'SU-05',
      name: 'Su 0,5 L',
      type: 'stockable',
      uomCode: 'C62',
      taxGroupId: group.id,
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
    supplier = await bare('Tedarikçi', 'supplier')
    await run('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })
    const buy = await run('purchase.create-order.v1', {
      supplierId: supplier,
      orderDate: '2026-12-01',
      lines: [{ variantId, qty: '1000', unitPrice: '20' }],
    })
    await run('purchase.confirm-order.v1', { id: buy.id, version: buy.version })
    await move('purchase.order', buy.id, '1000')
    const user = async (name: string) => {
      const role = await run('base.create-role.v1', { name, permissions: ORDER_PERMISSIONS })
      return (
        await run('base.create-user.v1', {
          name,
          email: `${name}@acme.test`,
          password: 'Katalog-Sifre-26X',
          roleIds: [role.id],
        })
      ).id
    }
    clerk = await user('talep')
    manager = await user('mudur')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('fatura adresi olmayan cariye satış faturası kesilmez; adres eklenince kesilir', async () => {
    const id = await bare('Adressiz Müşteri')
    const i = await run<Invoice>('finance.create-invoice.v1', {
      partnerId: id,
      invoiceDate: '2026-12-01',
      lines: [{ description: 'Hizmet', qty: '1', unitPrice: '100' }],
    })
    await expect(post(i.id)).rejects.toThrow(/fatura adresi yok/)
    await withInvoiceAddress(harness, companyId, id)
    expect((await post(i.id)).status).toBe('posted')
  })

  it('aynı tedarikçinin aynı numaralı faturası aynı yıl ikinci kez kesinleşmez', async () => {
    const bill = async (partnerId: string, supplierInvoiceNo: string, invoiceDate = '2026-12-01') => {
      const b = await run<Invoice>('finance.create-vendor-bill.v1', {
        partnerId,
        invoiceDate,
        supplierInvoiceNo,
        lines: [{ description: 'Hizmet', qty: '1', unitPrice: '100' }],
      })
      return run<Invoice>('finance.post-vendor-bill.v1', { id: b.id, version: b.version })
    }
    const first = await bill(supplier, 'ABC2026001')
    await expect(bill(supplier, 'abc2026001')).rejects.toThrow(/zaten kayıtlı/)
    expect((await bill(await bare('Başka Tedarikçi', 'supplier'), 'ABC2026001')).status).toBe('posted')
    expect((await bill(supplier, 'ABC2026001', '2025-12-01')).status).toBe('posted')
    // İptal edilen faturanın numarası yeniden girilebilir.
    await run('finance.cancel-vendor-bill.v1', { id: first.id, version: first.version, reason: 'yanlış tutar' })
    expect((await bill(supplier, 'ABC2026001')).status).toBe('posted')
  })

  it('sipariş satırından fazlası faturalanamaz; bölünen satırların miktarı toplanır', async () => {
    const c = await customer('Miktar Müşterisi')
    const o = await confirmed(c, {}, { invoicePolicy: 'ordered' })
    const draft = await invoiceOf(o.id)
    const over = await setQuantities(draft, ['12'])
    await expect(post(over.id)).rejects.toThrow(/faturalanabilir miktar 10/)
    const splitOver = await setQuantities(over, ['6', '5'])
    await expect(post(splitOver.id)).rejects.toThrow(/faturalanabilir miktar 10/)
    const split = await setQuantities(splitOver, ['5', '3'])
    await post(split.id)
    expect((await getOrder(o.id)).lines[0]!.qtyInvoiced).toBe('8')
    const rest = await invoiceOf(o.id)
    expect(rest.lines[0]!.qty).toBe('2')
    await expect(post((await setQuantities(rest, ['3'])).id)).rejects.toThrow(/daha önce faturalanan 8/)
  })

  it('kredi riskinde kısmen faturalanan siparişin yalnızca kalan kısmı sayılır', async () => {
    const c = await customer('Risk Müşterisi')
    const exposure = async () =>
      (await q<{ amount: string }>('sales.get-open-order-exposure.v1', { customerId: c })).amount
    const o = await confirmed(c, {}, { invoicePolicy: 'delivered' })
    expect(await exposure()).toBe('1000.00')
    await move('sales.order', o.id, '6')
    await post((await invoiceOf(o.id)).id)
    expect(await exposure()).toBe('400.00')
  })

  it('kapatılan siparişin açık sevk emri iptal edilir', async () => {
    const o = await confirmed(await customer('Kapatma Müşterisi'))
    await move('sales.order', o.id, '3')
    expect(await openTransfers('sales.order', o.id)).toHaveLength(1)
    await run('sales.close-order.v1', { id: o.id, version: (await getOrder(o.id)).version })
    expect(await openTransfers('sales.order', o.id)).toHaveLength(0)
    expect((await getOrder(o.id)).lines[0]!.qtyDelivered).toBe('3')
  })

  it('TL liste fiyatı dövizli siparişe belge tarihindeki kurla çevrilir; kur yoksa fiyat istenir', async () => {
    const c = await customer('Döviz Müşterisi')
    const list = await run('product.create-pricelist.v1', {
      code: 'GENEL',
      name: 'Genel',
      currencyCode: 'TRY',
      isDefault: true,
    })
    await run('product.save-pricelist-item.v1', { pricelistId: list.id, appliesTo: 'all', price: '4000' })
    await run('base.set-currency-rate.v1', { currencyCode: 'USD', date: '2026-12-01', type: 'buying', rate: '40' })
    const make = (currencyCode: string) =>
      run('sales.create-order.v1', {
        customerId: c,
        documentDate: '2026-12-02',
        currencyCode,
        lines: [{ variantId, qty: '1' }],
      })
    const o = await make('USD')
    expect([Number(o.lines[0]!.unitPrice), Number(o.lines[0]!.listPrice)]).toEqual([100, 100])
    expect(Number((await make('TRY')).lines[0]!.unitPrice)).toBe(4000)
    await expect(make('GBP')).rejects.toThrow()
  })

  it('onay talebi geri çekilen sipariş, fatura ve satın alma belgesi taslağa döner', async () => {
    await rule('sales.order', '1000')
    await rule('sales.order-discount')
    await rule('finance.invoice')
    await rule('purchase.order')
    const c = await customer('Onay Müşterisi')

    const o = await order(c, { unitPrice: '4000' }, {}, clerk)
    expect((await confirm(o.id, clerk)).status).toBe('pending_approval')
    await withdraw((await pending(o.number))[0]!.id)
    expect((await getOrder(o.id)).status).toBe('draft')
    expect((await confirm(o.id, clerk)).status).toBe('pending_approval')
    await withdraw((await pending(o.number))[0]!.id)

    const i = await run<Invoice>(
      'finance.create-invoice.v1',
      { partnerId: c, invoiceDate: '2026-12-01', lines: [{ description: 'Hizmet', qty: '1', unitPrice: '100' }] },
      clerk
    )
    expect((await run('finance.post-invoice.v1', { id: i.id, version: i.version }, clerk)).status).toBe(
      'pending_approval'
    )
    await withdraw((await pending()).find((r) => r.documentType === 'finance.invoice')!.id)
    expect((await q<Invoice>('finance.get-invoice.v1', { id: i.id })).status).toBe('draft')

    const b = await run(
      'purchase.create-order.v1',
      { supplierId: supplier, orderDate: '2026-12-01', lines: [{ variantId, qty: '1', unitPrice: '20' }] },
      clerk
    )
    expect((await run('purchase.confirm-order.v1', { id: b.id, version: b.version }, clerk)).status).toBe(
      'pending_approval'
    )
    await withdraw((await pending(b.number))[0]!.id)
    expect((await q<Doc>('purchase.get-order.v1', { id: b.id })).status).toBe('draft')

    await rule('purchase.requisition')
    const r = await run(
      'purchase.create-requisition.v1',
      { reason: 'Üretim ihtiyacı', lines: [{ variantId, qty: '5' }] },
      clerk
    )
    await run('purchase.submit-requisition.v1', { id: r.id, version: r.version }, clerk)
    await withdraw((await pending(r.number))[0]!.id)
    expect((await q<Doc>('purchase.get-requisition.v1', { id: r.id })).status).toBe('draft')
  })

  it('iskonto onayından sonra tutar onayı da talep sahibi adına istenir', async () => {
    const c = await customer('İskonto Müşterisi')
    await run('sales.save-customer-terms.v1', { customerId: c, maxDiscount: '5' })
    const o = await order(c, { unitPrice: '4000', discount1: '20' }, {}, clerk)
    await confirm(o.id, clerk)
    const [first] = await pending(o.number)
    expect(first!.documentType).toBe('sales.order-discount')
    await approve(first!.id)
    expect((await getOrder(o.id)).status).toBe('pending_approval')
    const [second] = await pending(o.number)
    expect([second!.documentType, second!.requestedBy]).toEqual(['sales.order', clerk])
    await approve(second!.id)
    expect((await getOrder(o.id)).status).toBe('confirmed')

    // Tutar kuralının altındaki sipariş tek onayla onaylanır.
    const small = await order(c, { qty: '1', unitPrice: '500' }, {}, clerk)
    const s = await confirm(small.id, clerk)
    // İskonto yazılmadı ama 4.000 liste fiyatının altına inildi: iskonto üst sınırı yine denetlenir.
    expect([s.status, s.approvalReason]).toEqual(['pending_approval', expect.stringContaining('üst sınırını')])
    await approve((await pending(small.number))[0]!.id)
    expect((await getOrder(small.id)).status).toBe('confirmed')
  })

  it('onay beklerken bloke olan carinin siparişi onayda kilitlenmez, taslağa döner', async () => {
    const c = await customer('Bloke Müşteri')
    const o = await order(c, { unitPrice: '4000' }, {}, clerk)
    await confirm(o.id, clerk)
    await run('contacts.set-partner-risk-status.v1', { id: c, status: 'blocked', reason: 'ödemiyor' })
    await approve((await pending(o.number))[0]!.id)
    expect((await getOrder(o.id)).status).toBe('draft')
  })
})
