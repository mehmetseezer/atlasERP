/**
 * finance modülü, birinci dilim (Modül Kitapçığı finance): satış ve alış faturası, vergi dökümü
 * (iş kuralı 2, kabul 1), tevkifat (iş kuralı 3, kabul 2), kesinleştirme ve numara (iş kuralı 1),
 * kesinleşmiş faturanın değiştirilemezliği (iş kuralı 5, kabul 3), iptal ve ters kayıt (iş
 * kuralları 6, 7), kaynak komutları ve idempotency (iş kuralı 15, kabul 6), satış ve satın almanın
 * beklediği olaylar, cari bakiye ve risk kullanımı (sales kredi kontrolü) ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness, withInvoiceAddress } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const VKN = ['1234567808', '1234578925', '1234590042']

interface Invoice {
  id: string
  number: string
  status: string
  paymentState: string | null
  version: number
  dueDate: string
  residual: string
  totals: { subtotal: string; tax: string; withholding: string; total: string; payable: string; payableLocal: string }
  lines: Array<{ id: string; netAmount: string; taxAmount: string; withheldAmount: string; source: unknown }>
  taxes: Array<{ rate: string; baseAmount: string; amount: string; withheldAmount: string; withholdingCode: string }>
}
interface Balance {
  balance: string
  overdue: string
}
interface SalesOrder {
  id: string
  version: number
  status: string
  invoiceStatus: string
  lines: Array<{ id: string; qtyInvoiced: string }>
}
interface PurchaseOrder {
  id: string
  version: number
  billStatus: string
  lines: Array<{ id: string; qtyBilled: string }>
}

describe('Finans · fatura ve cari hareket', () => {
  let harness: HttpHarness
  let companyId: string
  let customer: string
  let other: string
  let supplier: string
  let designated: string
  let cleaning: string
  let variantId: string
  let vat20: string
  let vat10: string

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const invoice = (partnerId: string, lines: unknown[], over: Record<string, unknown> = {}) =>
    run<Invoice>('finance.create-invoice.v1', { partnerId, invoiceDate: '2026-12-01', lines, ...over })
  const post = (i: Invoice) => run<Invoice>('finance.post-invoice.v1', { id: i.id, version: i.version })
  const balance = (partnerId: string) => q<Balance>('finance.get-partner-balance.v1', { partnerId })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'purchase', 'finance'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const taxes = await q<
      Array<{
        id: string
        type: string
        scope: string
        isActive: boolean
        rate: { numerator: number; denominator: number }
      }>
    >('base.list-taxes.v1', {})
    const vat = (n: number) =>
      taxes.find(
        (t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * n === t.rate.denominator
      )!.id
    vat20 = vat(5)
    vat10 = vat(10)
    const group = await run<{ id: string }>('product.create-tax-group.v1', {
      code: 'KDV20',
      name: 'KDV %20',
      saleTaxIds: [vat20],
      purchaseTaxIds: [vat20],
    })
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'HZM-01',
      name: 'Danışmanlık',
      type: 'service',
      uomCode: 'C62',
      taxGroupId: group.id,
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
    const taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    const partner = async (name: string, taxNumber: string, roles: string[], over = {}) =>
      withInvoiceAddress(
        harness,
        companyId,
        (
          await run<{ id: string }>('contacts.create-partner.v1', {
            kind: 'company',
            name,
            countryCode: 'TR',
            taxNumber,
            taxOfficeId,
            roles,
            ...over,
          })
        ).id
      )
    customer = await partner('Delta Gıda A.Ş.', VKN[0]!, ['customer'])
    other = await partner('Kredili Ticaret A.Ş.', VKN[1]!, ['customer'])
    supplier = await partner('Tedarik Metal A.Ş.', VKN[2]!, ['supplier'])
    designated = await partner('Belirlenmiş Alıcı A.Ş.', '5554443334', ['customer'], { isDesignatedBuyer: true })
    const withheld = await run<{ id: string }>('product.create-tax-group.v1', {
      code: 'TEMIZLIK',
      name: 'Temizlik',
      saleTaxIds: [vat20],
      purchaseTaxIds: [vat20],
      withholdingCode: '612',
    })
    const c = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'HZM-02',
      name: 'Temizlik hizmeti',
      type: 'service',
      uomCode: 'C62',
      taxGroupId: withheld.id,
    })
    await run('product.change-lifecycle.v1', { id: c.id, version: c.version, to: 'active' })
    cleaning = c.variants[0]!.id
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('kısmi tevkifat alt sınırı: KDV dahil 12.000 TL’yi aşmayan 2026 işleminde uygulanmaz, aşınca tamamına', async () => {
    const line = (unitPrice: string, over = {}) => ({ variantId: cleaning, qty: '1', unitPrice, ...over })
    const at = await invoice(designated, [line('10000')])
    expect(at.totals).toMatchObject({ tax: '2000.00', withholding: '0.00', payable: '12000.00' })
    const above = await invoice(designated, [line('10000.01')])
    expect(above.totals).toMatchObject({ withholding: '1800.00' })
    // Aynı işin satırları birlikte değerlendirilir.
    const split = await invoice(designated, [line('6000'), line('6000')])
    expect(split.totals).toMatchObject({ tax: '2400.00', withholding: '2160.00' })
    // 2024'ün ilk iki ayında sınır 2.000 TL idi.
    const old = await run<Invoice>('finance.create-invoice.v1', {
      partnerId: designated,
      invoiceDate: '2024-02-29',
      lines: [line('5000')],
    })
    expect(old.totals.withholding).toBe('900.00')

    // Elle seçilen kod korunur; fatura ekranı uyarır.
    const typed = await invoice(customer, [line('100', { withholdingCode: '612' })])
    expect(typed.totals.withholding).toBe('18.00')
    expect(typed as unknown as { withholdingBelowLimit: unknown }).toMatchObject({
      withholdingBelowLimit: { codes: ['612'], limit: '12000.00' },
    })
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    expect((await client.request('GET', `/finance/invoices/${typed.id}`)).text).toContain('tevkifat sınırını aşmıyor')
    expect((await client.request('GET', `/finance/invoices/${above.id}`)).text).not.toContain('sınırını aşmıyor')
  })

  it('3 satırlı, iki farklı KDV oranlı faturada KDV satırda yuvarlanır ve belge toplamıyla 0,00 fark vardır', async () => {
    const draft = await invoice(customer, [
      { description: 'Kalem A', qty: '1', unitPrice: '0.3333', taxIds: [vat20] },
      { description: 'Kalem B', qty: '1', unitPrice: '0.3333', taxIds: [vat20] },
      { description: 'Kalem C', qty: '1', unitPrice: '10.05', taxIds: [vat10] },
    ])
    expect(draft.status).toBe('draft')
    expect(draft.number).toBe('')
    const k20 = draft.taxes.find((t) => t.rate === '1/5')!
    expect(k20).toMatchObject({ baseAmount: '0.66', amount: '0.14' })
    const cents = (v: string) => Math.round(Number(v) * 100)
    const breakdown = draft.taxes.reduce((s, t) => s + cents(t.amount), 0)
    expect(draft.lines.reduce((s, l) => s + cents(l.taxAmount), 0)).toBe(breakdown)
    expect(cents(draft.totals.total)).toBe(cents(draft.totals.subtotal) + breakdown)
  })

  it('10.000 TL + %20 KDV, 9/10 tevkifatlı satış faturası: KDV 2.000, tevkif 1.800, tahsil edilecek 10.200; kesinleşince numara ve cari borç', async () => {
    const draft = await invoice(customer, [
      { description: 'Etüt-proje hizmeti', qty: '1', unitPrice: '10000', taxIds: [vat20], withholdingCode: '602' },
    ])
    expect(draft.totals).toMatchObject({
      tax: '2000.00',
      withholding: '1800.00',
      total: '12000.00',
      payable: '10200.00',
    })
    const posted = await post(draft)
    expect(posted.status).toBe('posted')
    expect(posted.number).toMatch(/^SF-2026-\d{6}$/)
    expect(posted).toMatchObject({ residual: '10200.00', paymentState: 'unpaid' })
    expect((await balance(customer)).balance).toBe('10200.00')
    expect((await harness.drainOutbox()).dead).toBe(0)
  })

  it('kesinleşmiş fatura değiştirilemez (kabul 3); iptal ters kayıt yazar, numara boşa düşmez', async () => {
    const posted = await post(
      await invoice(other, [{ description: 'Hizmet', qty: '2', unitPrice: '100', taxIds: [vat20] }])
    )
    await expect(
      run('finance.save-invoice-lines.v1', { id: posted.id, version: posted.version, lines: [] })
    ).rejects.toThrow(/Kesinleşmiş fatura değiştirilemez/)
    await expect(
      run('finance.update-invoice.v1', { id: posted.id, version: posted.version, partnerId: other })
    ).rejects.toThrow(/Kesinleşmiş fatura değiştirilemez/)
    await expect(run('finance.delete-invoice.v1', { id: posted.id })).rejects.toThrow(/taslak/)
    expect((await balance(other)).balance).toBe('240.00')
    await expect(
      run('finance.cancel-invoice.v1', { id: posted.id, version: posted.version, reason: '' })
    ).rejects.toThrow()
    const cancelled = await run<Invoice>('finance.cancel-invoice.v1', {
      id: posted.id,
      version: posted.version,
      reason: 'Yanlış cari',
    })
    expect(cancelled).toMatchObject({ status: 'cancelled', number: posted.number })
    expect((await balance(other)).balance).toBe('0.00')
    const statement = await q<{ entries: Array<{ docType: string; debit: string; credit: string }> }>(
      'finance.get-partner-statement.v1',
      { partnerId: other }
    )
    expect(statement.entries.map((e) => e.docType)).toEqual(['invoice', 'invoice_cancel'])
    expect((await harness.drainOutbox()).dead).toBe(0)
  })

  it('cari rolü uymayan ve satırsız fatura kesinleşmez; ürün seçilince birim ve vergi üründen gelir', async () => {
    await expect(invoice(supplier, [])).rejects.toThrow()
    const empty = await invoice(customer, [])
    await expect(post(empty)).rejects.toThrow(/Satırı olmayan/)
    const withProduct = await run<Invoice>('finance.save-invoice-lines.v1', {
      id: empty.id,
      version: empty.version,
      lines: [{ variantId, qty: '3', unitPrice: '50' }],
    })
    expect(withProduct.totals).toMatchObject({ subtotal: '150.00', tax: '30.00', payable: '180.00' })
    await run('finance.delete-invoice.v1', { id: empty.id })
  })

  it('satış siparişinden taslak: aynı idempotency anahtarı ilk taslağı döner (kabul 6); kesinleşince siparişte faturalanan miktar yazılır, iptalde geri alınır', async () => {
    const draft = await run<SalesOrder>('sales.create-order.v1', {
      customerId: customer,
      invoicePolicy: 'ordered',
      lines: [{ variantId, qty: '4', unitPrice: '100' }],
    })
    const order = await run<SalesOrder>('sales.confirm-order.v1', { id: draft.id, version: draft.version })
    const command = {
      partnerId: customer,
      invoiceDate: '2026-12-10',
      source: { module: 'sales', type: 'sales.order', id: order.id },
      lines: [
        {
          variantId,
          qty: '4',
          unitPrice: '100',
          source: { module: 'sales', type: 'sales.order', id: order.id, lineId: order.lines[0]!.id },
        },
      ],
      idempotencyKey: `sales.order:${order.id}:1`,
    }
    const first = await run<Invoice>('finance.create-invoice-draft.v1', command)
    const again = await run<Invoice>('finance.create-invoice-draft.v1', command)
    expect(again.id).toBe(first.id)
    expect((await q<Invoice[]>('finance.list-invoices-by-source.v1', command.source)).length).toBe(1)
    const posted = await post(first)
    expect((await harness.drainOutbox()).dead).toBe(0)
    let now = await q<SalesOrder>('sales.get-order.v1', { id: order.id })
    expect(now.lines[0]!.qtyInvoiced).toBe('4')
    await run('finance.cancel-invoice.v1', { id: posted.id, version: posted.version, reason: 'Fiyat hatası' })
    expect((await harness.drainOutbox()).dead).toBe(0)
    now = await q<SalesOrder>('sales.get-order.v1', { id: order.id })
    expect(now.lines[0]!.qtyInvoiced).toBe('0')
  })

  it('satın alma siparişinden satıcı faturası: tedarikçi fatura no zorunlu; kesinleşince faturalanan miktar ve cari alacak yazılır', async () => {
    const draft = await run<PurchaseOrder>('purchase.create-order.v1', {
      supplierId: supplier,
      orderDate: '2026-12-01',
      billPolicy: 'ordered',
      lines: [{ variantId, qty: '5', unitPrice: '20' }],
    })
    const order = await run<PurchaseOrder>('purchase.confirm-order.v1', { id: draft.id, version: draft.version })
    const bill = await run<Invoice>('finance.create-vendor-bill-draft.v1', {
      partnerId: supplier,
      invoiceDate: '2026-12-05',
      source: { module: 'purchase', type: 'purchase.order', id: order.id },
      lines: [
        {
          variantId,
          qty: '5',
          unitPrice: '20',
          source: { module: 'purchase', type: 'purchase.order', id: order.id, lineId: order.lines[0]!.id },
        },
      ],
      idempotencyKey: `purchase.order:${order.id}:1`,
    })
    await expect(run('finance.post-vendor-bill.v1', { id: bill.id, version: bill.version })).rejects.toThrow()
    const withNo = await run<Invoice>('finance.update-vendor-bill.v1', {
      id: bill.id,
      version: bill.version,
      partnerId: supplier,
      invoiceDate: '2026-12-05',
      supplierInvoiceNo: 'TDR2026000000123',
    })
    const posted = await run<Invoice>('finance.post-vendor-bill.v1', { id: withNo.id, version: withNo.version })
    expect(posted.number).toMatch(/^AF-2026-\d{6}$/)
    expect(posted.totals.payable).toBe('120.00')
    expect((await harness.drainOutbox()).dead).toBe(0)
    const po = await q<PurchaseOrder>('purchase.get-order.v1', { id: order.id })
    expect(po.lines[0]!.qtyBilled).toBe('5')
    expect((await balance(supplier)).balance).toBe('-120.00')
    // Satış yönlü sorgu satıcı faturasını görmez.
    await expect(q('finance.get-invoice.v1', { id: posted.id })).rejects.toThrow(/bulunamadı/)
  })

  it('sales kredi kontrolü finans açık bakiyesini kullanır', async () => {
    await run('contacts.set-partner-credit-limit.v1', { id: customer, creditLimit: '10500', currency: 'TRY' })
    const exposure = await q<{ openBalance: string; total: string }>('finance.get-partner-exposure.v1', {
      partnerId: customer,
    })
    expect(exposure.openBalance).toBe('10200.00')
    // 10.200 açık bakiye + 360 sipariş > 10.500 limit
    const draft = await run<SalesOrder>('sales.create-order.v1', {
      customerId: customer,
      lines: [{ variantId, qty: '3', unitPrice: '100' }],
    })
    const held = await run<SalesOrder>('sales.confirm-order.v1', { id: draft.id, version: draft.version })
    expect(held.status).toBe('on_hold')
  })

  it('ekranlar: liste, kayıt, satır ekleme, kesinleştirme, cari hesaplar ve ekstre', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const created = await client.request('POST', '/finance/invoices', {
      form: { _csrf: client.csrfToken, partnerId: other, invoiceDate: '2026-12-12' },
    })
    expect(created.status).toBe(303)
    const id = /\/finance\/invoices\/([^/?]+)/.exec(created.headers.get('location')!)![1]!
    const added = await client.request('POST', `/finance/invoices/${id}/lines`, {
      form: { _csrf: client.csrfToken, description: 'Kurulum', qty: '1', unitPrice: '1000,50', taxId: vat20 },
    })
    expect(added.status).toBe(303)
    const page = await client.request('GET', `/finance/invoices/${id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Vergi dökümü')
    expect(page.text).toContain('Kesinleştir')
    expect(page.text).not.toContain('@!component')
    const doc = await q<Invoice>('finance.get-invoice.v1', { id })
    const posted = await client.request('POST', `/finance/invoices/${id}/actions/post`, {
      form: { _csrf: client.csrfToken, version: String(doc.version) },
    })
    expect(posted.status).toBe(303)
    expect((await q<Invoice>('finance.get-invoice.v1', { id })).status).toBe('posted')
    for (const path of [
      '/finance/workspace',
      '/finance/invoices',
      '/finance/invoices/new',
      `/finance/invoices/${id}`,
      '/finance/bills',
      '/finance/bills/new',
      '/finance/partners',
      `/finance/partners/${other}`,
    ]) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toContain('@!component')
    }
    const csv = await client.request('GET', '/finance/invoices/export')
    expect(csv.status).toBe(200)
    expect(csv.text).toContain('Fatura no')
  })
})
