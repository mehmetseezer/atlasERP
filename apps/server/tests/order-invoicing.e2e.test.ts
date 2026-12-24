/**
 * Siparişten fatura (Modül Kitapçığı sales iş kuralı 8, 9 ve kabul 5; purchase iş kuralı 6): sevk
 * edilen ya da kabul edilen miktardan taslak, açık taslak varken ikinci taslak açılmaması, kısmi
 * faturalama, fatura iptalinden sonra yeniden faturalama, izinler, ekran düğmeleri ve finance ya da
 * stock kurulu değilken davranış.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Order {
  id: string
  number: string
  status: string
  version: number
  invoiceStatus: string
  billStatus: string
  lines: Array<{ id: string; qtyDelivered: string; qtyInvoiced: string; qtyToInvoice: string; qtyBilled: string }>
}
interface Invoice {
  id: string
  number: string
  status: string
  version: number
  notes: string
  currencyCode: string
  dispatchRefs: Array<{ no: string; date: string }>
  totals: { subtotal: string; tax: string; total: string }
  lines: Array<{ qty: string; unitPrice: string; discountRate: string; netAmount: string }>
}
interface Transfer {
  id: string
  number: string
  status: string
  lines: Array<{ id: string }>
}
type Opened = { invoiceId: string; created: boolean }

async function setup(installModules: string[]) {
  const harness = await startHttpApp({ installModules })
  const { companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
    company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
    admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
  })
  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const taxes = await q<
    Array<{ id: string; type: string; scope: string; isActive: boolean; rate: { numerator: number; denominator: number } }>
  >('base.list-taxes.v1', {})
  const vat = taxes.find(
    (t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator
  )!.id
  const group = await run<{ id: string }>('product.create-tax-group.v1', {
    code: 'KDV20',
    name: 'KDV %20',
    saleTaxIds: [vat],
    purchaseTaxIds: [vat],
  })
  const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
    code: 'SU-05',
    name: 'Su 0,5 L',
    type: 'stockable',
    uomCode: 'C62',
    taxGroupId: group.id,
  })
  await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
  const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
  const partner = async (name: string, taxNumber: string, role: string) =>
    (
      await run<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company',
        name,
        countryCode: 'TR',
        taxNumber,
        taxOfficeId,
        roles: [role],
      })
    ).id
  const customer = await partner('Delta Gıda A.Ş.', '1234567808', 'customer')
  const supplier = await partner('Tedarik Metal A.Ş.', '1234578925', 'supplier')
  const variantId = p.variants[0]!.id
  const drain = async () => expect((await harness.drainOutbox()).dead).toBe(0)
  const sale = async (over: Record<string, unknown> = {}, line: Record<string, unknown> = {}) => {
    const d = await run<Order>('sales.create-order.v1', {
      customerId: customer,
      invoicePolicy: 'delivered',
      lines: [{ variantId, qty: '10', unitPrice: '100', ...line }],
      ...over,
    })
    return run<Order>('sales.confirm-order.v1', { id: d.id, version: d.version })
  }
  const getSale = (id: string) => q<Order>('sales.get-order.v1', { id })
  const invoiceSale = async (id: string, as?: string) =>
    run<Opened>('sales.invoice-order.v1', { id, version: (await getSale(id)).version }, as)
  const getInvoice = (id: string) => q<Invoice>('finance.get-invoice.v1', { id })
  const post = async (id: string) => {
    const i = await getInvoice(id)
    return run<Invoice>('finance.post-invoice.v1', { id, version: i.version })
  }
  return { harness, run, q, drain, sale, getSale, invoiceSale, getInvoice, post, customer, supplier, variantId }
}
type App = Awaited<ReturnType<typeof setup>>

describe('Siparişten fatura · stock ve finance kurulu', () => {
  let app: App
  let harness: HttpHarness

  const transfers = async (type: string, id: string) =>
    (await app.q<Transfer[]>('stock.list-transfers-by-source.v1', { type, id })).filter(
      (t) => t.status !== 'done' && t.status !== 'cancelled'
    )
  const move = async (type: string, id: string, qtyDone: string) => {
    const [t] = await transfers(type, id)
    await app.run('stock.validate-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qtyDone }] })
    await app.drain()
    return t!.number
  }
  const purchase = async (over: Record<string, unknown> = {}) => {
    const d = await app.run<Order>('purchase.create-order.v1', {
      supplierId: app.supplier,
      orderDate: '2026-12-01',
      lines: [{ variantId: app.variantId, qty: '100', unitPrice: '20', discount: '10' }],
      ...over,
    })
    return app.run<Order>('purchase.confirm-order.v1', { id: d.id, version: d.version })
  }
  const getPurchase = (id: string) => app.q<Order>('purchase.get-order.v1', { id })
  const billPurchase = async (id: string) =>
    app.run<Opened>('purchase.bill-order.v1', { id, version: (await getPurchase(id)).version })
  const getBill = (id: string) => app.q<Invoice>('finance.get-vendor-bill.v1', { id })
  const postBill = async (id: string, supplierInvoiceNo: string) => {
    const b = await getBill(id)
    const u = await app.run<Invoice>('finance.update-vendor-bill.v1', {
      id,
      version: b.version,
      partnerId: app.supplier,
      supplierInvoiceNo,
    })
    const posted = await app.run<Invoice>('finance.post-vendor-bill.v1', { id, version: u.version })
    await app.drain()
    return posted
  }

  beforeAll(async () => {
    app = await setup(['base', 'contacts', 'product', 'stock', 'sales', 'purchase', 'finance'])
    harness = app.harness
    await app.run('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })
    // Satışların sevk edilebilmesi için stok girişi
    const o = await purchase({ lines: [{ variantId: app.variantId, qty: '500', unitPrice: '20' }] })
    await move('purchase.order', o.id, '500')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('10 adetten 6 sevk: taslak 6 adet, iskonto ve irsaliye bilgisiyle; açık taslak varken ikincisi açılmaz', async () => {
    const o = await app.sale({}, { discount1: '10', discount2: '5' })
    await expect(app.invoiceSale(o.id)).rejects.toThrow(/Faturalanacak miktar yok/)
    const no = await move('sales.order', o.id, '6')
    const first = await app.invoiceSale(o.id)
    expect(first.created).toBe(true)
    const draft = await app.getInvoice(first.invoiceId)
    expect(draft).toMatchObject({ status: 'draft', currencyCode: 'TRY', notes: `Sipariş: ${o.number}` })
    expect(draft.lines).toHaveLength(1)
    expect(draft.lines[0]).toMatchObject({ qty: '6', discountRate: '14.5', netAmount: '513.00' })
    expect(draft.totals).toMatchObject({ subtotal: '513.00', tax: '102.60', total: '615.60' })
    expect(draft.dispatchRefs.map((d) => d.no)).toEqual([no])
    expect(await app.invoiceSale(o.id)).toEqual({ invoiceId: first.invoiceId, created: false })

    // Kesinleşince (kabul 5) faturalanan 6; hemen yeniden faturalama çift fatura
    // açmaz. Olay arka planda da işlenebildiğinden hangi denetimin yakaladığı zamana bağlıdır.
    await app.post(first.invoiceId)
    await expect(app.invoiceSale(o.id)).rejects.toThrow(/henüz işlenmedi|ekrandayken değişti|miktar yok/)
    await app.drain()
    const now = await app.getSale(o.id)
    expect(now.invoiceStatus).toBe('partial')
    expect(now.lines[0]).toMatchObject({ qtyInvoiced: '6', qtyToInvoice: '0' })
    await expect(app.invoiceSale(o.id)).rejects.toThrow(/Faturalanacak miktar yok/)

    // Kalan 4 sevk edilir: ikinci fatura yalnızca onu ve yalnızca ikinci irsaliyeyi taşır.
    const second = await move('sales.order', o.id, '4')
    const rest = await app.invoiceSale(o.id)
    const restDraft = await app.getInvoice(rest.invoiceId)
    expect(restDraft.lines[0]!.qty).toBe('4')
    expect(restDraft.dispatchRefs.map((d) => d.no)).toEqual([second])
    const posted = await app.post(rest.invoiceId)
    await app.drain()
    expect((await app.getSale(o.id)).status).toBe('done')

    // İptal edilen fatura aynı miktarı yeniden faturalanabilir yapar.
    await app.run('finance.cancel-invoice.v1', { id: posted.id, version: posted.version, reason: 'Yanlış tarih' })
    await app.drain()
    const again = await app.invoiceSale(o.id)
    expect(again.created).toBe(true)
    expect(again.invoiceId).not.toBe(rest.invoiceId)
    expect((await app.getInvoice(again.invoiceId)).lines[0]!.qty).toBe('4')
  })

  it('taslak silinince yeniden faturalanır; açık taslak varken sipariş iptal edilemez', async () => {
    const o = await app.sale({ invoicePolicy: 'ordered' })
    const first = await app.invoiceSale(o.id)
    expect((await app.getInvoice(first.invoiceId)).lines[0]!.qty).toBe('10')
    const cancel = async () => app.run('sales.cancel-order.v1', { id: o.id, version: (await app.getSale(o.id)).version })
    await expect(cancel()).rejects.toThrow(/kesinleşmemiş satış faturası/)
    await app.run('finance.delete-invoice.v1', { id: first.invoiceId })
    const second = await app.invoiceSale(o.id)
    expect(second.created).toBe(true)
    await app.run('finance.delete-invoice.v1', { id: second.invoiceId })
    await cancel()
    await expect(app.invoiceSale(o.id)).rejects.toThrow(/Yalnızca onaylı sipariş/)
  })

  it('kapatılan siparişte sipariş politikasında bile yalnızca sevk edilen faturalanır', async () => {
    const o = await app.sale({ invoicePolicy: 'ordered' })
    await move('sales.order', o.id, '3')
    await app.run('sales.close-order.v1', { id: o.id, version: (await app.getSale(o.id)).version })
    const r = await app.invoiceSale(o.id)
    expect((await app.getInvoice(r.invoiceId)).lines[0]!.qty).toBe('3')
  })

  it('finans izni olmayan satışçı faturalayamaz ve düğmeyi görmez', async () => {
    const role = await app.run<{ id: string }>('base.create-role.v1', {
      name: 'Satışçı',
      permissions: ['sales.order.read', 'sales.order.read-all', 'contacts.partner.read', 'product.product.read'],
    })
    const user = await app.run<{ id: string }>('base.create-user.v1', {
      name: 'Satışçı',
      email: 'satisci@acme.test',
      password: 'Katalog-Sifre-26X',
      roleIds: [role.id],
    })
    const o = await app.sale({ invoicePolicy: 'ordered' })
    expect(await app.q('sales.get-order-invoicing.v1', { id: o.id }, user.id)).toEqual({
      canInvoice: false,
      openInvoiceId: null,
    })
    await expect(app.invoiceSale(o.id, user.id)).rejects.toThrow(/finance\.invoice\.create/)
  })

  it('satın alma: 100 siparişten 60 kabul → 60 adetlik alış faturası; fiyat farkı açılmaz, kalan sonra faturalanır', async () => {
    const o = await purchase()
    await expect(billPurchase(o.id)).rejects.toThrow(/Faturalanacak miktar yok/)
    await move('purchase.order', o.id, '60')
    const first = await billPurchase(o.id)
    const draft = await getBill(first.invoiceId)
    expect(draft.lines[0]).toMatchObject({ qty: '60', discountRate: '10', netAmount: '1080.00' })
    expect(await billPurchase(o.id)).toEqual({ invoiceId: first.invoiceId, created: false })
    await postBill(first.invoiceId, 'TDR2026000000001')
    let now = await getPurchase(o.id)
    expect(now.billStatus).toBe('partial')
    expect(now.lines[0]!.qtyBilled).toBe('60')
    expect(await app.q('purchase.list-match-exceptions.v1', { orderId: o.id })).toEqual([])
    await move('purchase.order', o.id, '40')
    const rest = await billPurchase(o.id)
    expect((await getBill(rest.invoiceId)).lines[0]!.qty).toBe('40')
    await postBill(rest.invoiceId, 'TDR2026000000002')
    now = await getPurchase(o.id)
    expect(now).toMatchObject({ status: 'done', billStatus: 'full' })
  })

  it('satın alma: açık taslak varken sipariş iptal edilemez', async () => {
    const o = await purchase({ billPolicy: 'ordered' })
    const r = await billPurchase(o.id)
    const cancel = async () =>
      app.run('purchase.cancel-order.v1', { id: o.id, version: (await getPurchase(o.id)).version })
    await expect(cancel()).rejects.toThrow(/kesinleşmemiş alış faturası/)
    await app.run('finance.delete-vendor-bill.v1', { id: r.invoiceId })
    await cancel()
    expect((await getPurchase(o.id)).status).toBe('cancelled')
  })

  it('iade faturası (taslak ya da kesinleşmiş) kalan miktarın faturalanmasını engellemez', async () => {
    const o = await app.sale()
    await move('sales.order', o.id, '6')
    const first = await app.invoiceSale(o.id)
    await app.post(first.invoiceId)
    await app.drain()
    const ret = await app.run<Invoice>('finance.create-return-invoice.v1', { invoiceId: first.invoiceId })
    await move('sales.order', o.id, '4')
    const rest = await app.invoiceSale(o.id)
    expect(rest.created).toBe(true)
    await app.run('finance.delete-invoice.v1', { id: rest.invoiceId })
    // Kesinleşmesi için müşterinin iade fatura numarası gerekir.
    await app.run('finance.update-invoice.v1', {
      id: ret.id,
      version: ret.version,
      partnerId: app.customer,
      supplierInvoiceNo: 'DLT2026000000001',
    })
    await app.post(ret.id)
    await app.drain()
    expect((await app.invoiceSale(o.id)).created).toBe(true)

    const po = await purchase()
    await move('purchase.order', po.id, '60')
    const bill = await billPurchase(po.id)
    await postBill(bill.invoiceId, 'TDR2026000000003')
    await app.run('finance.create-vendor-return-invoice.v1', { invoiceId: bill.invoiceId })
    await move('purchase.order', po.id, '40')
    expect((await billPurchase(po.id)).created).toBe(true)
  })

  it('ekranlar: düğme taslağa götürür, sonra yerini taslak bağlantısı alır', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const so = await app.sale({ invoicePolicy: 'ordered' })
    const po = await purchase({ billPolicy: 'ordered' })
    for (const [path, label, action, target, version] of [
      [`/sales/orders/${so.id}`, 'Faturala', 'invoice', '/finance/invoices/', (await app.getSale(so.id)).version],
      [`/purchase/orders/${po.id}`, 'Alış faturası aç', 'bill', '/finance/bills/', (await getPurchase(po.id)).version],
    ] as const) {
      const page = await client.request('GET', path)
      expect(page.text).toContain(`act-${action}`)
      expect(page.text).toContain(label)
      const res = await client.request('POST', `${path}/actions/${action}`, {
        form: { _csrf: client.csrfToken, version: String(version) },
      })
      expect(res.status).toBe(303)
      const location = res.headers.get('location')!
      expect(location).toContain(target)
      expect((await client.request('GET', location)).status).toBe(200)
      const after = await client.request('GET', path)
      expect(after.text).not.toContain(`act-${action}`)
      expect(after.text).toContain('Taslak faturayı aç')
      expect(after.text).toContain(location)
    }
  })
})

describe('Siparişten fatura · opsiyonel modüller eksik', () => {
  it('stock yokken onayda sevk edilmiş sayılan sipariş kısmi faturalardan sonra tamamlanır', async () => {
    const app = await setup(['base', 'contacts', 'product', 'sales', 'finance'])
    try {
      const s = await app.q<Record<string, unknown>>('sales.get-settings.v1', {})
      await app.run('sales.update-settings.v1', { ...s, deliverWithoutStock: true })
      const o = await app.sale()
      const first = await app.invoiceSale(o.id)
      // Kullanıcı taslakta miktarı 6'ya düşürür.
      const d = await app.q<{ version: number; lines: Array<{ source: unknown; variantId: string }> }>(
        'finance.get-invoice.v1',
        { id: first.invoiceId }
      )
      await app.run('finance.save-invoice-lines.v1', {
        id: first.invoiceId,
        version: d.version,
        lines: [{ variantId: app.variantId, qty: '6', unitPrice: '100', source: d.lines[0]!.source }],
      })
      await app.post(first.invoiceId)
      await app.drain()
      expect((await app.getSale(o.id)).lines[0]).toMatchObject({ qtyDelivered: '10', qtyInvoiced: '6', qtyToInvoice: '4' })
      await app.post((await app.invoiceSale(o.id)).invoiceId)
      await app.drain()
      expect((await app.getSale(o.id)).status).toBe('done')
    } finally {
      await app.harness.close()
    }
  }, 120_000)

  it('finance yokken düğme gizlidir ve komut anlaşılır hata verir', async () => {
    const app = await setup(['base', 'contacts', 'product', 'stock', 'sales', 'purchase'])
    try {
      await app.run('stock.create-warehouse.v1', { code: 'MRK', name: 'Merkez' })
      const o = await app.sale({ invoicePolicy: 'ordered' })
      expect(await app.q('sales.get-order-invoicing.v1', { id: o.id })).toEqual({ canInvoice: false, openInvoiceId: null })
      await expect(app.invoiceSale(o.id)).rejects.toThrow(/Finans modülü kurulu değil/)
      const client = app.harness.client()
      await client.login(ADMIN.email, ADMIN.password)
      expect((await client.request('GET', `/sales/orders/${o.id}`)).text).not.toContain('Faturala<')
    } finally {
      await app.harness.close()
    }
  }, 120_000)
})
