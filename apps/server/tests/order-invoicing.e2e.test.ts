/**
 * Siparişten fatura (Modül Kitapçığı sales iş kuralı 8, 9 ve kabul 5; purchase iş kuralı 6): sevk
 * edilen ya da kabul edilen miktardan taslak, açık taslak varken ikinci taslak açılmaması, kısmi
 * faturalama, fatura iptalinden sonra yeniden faturalama, izinler, ekran düğmeleri ve finance ya da
 * stock kurulu değilken davranış. Onaylı satış ve satın alma iadesinden iade faturası (sales iş
 * kuralı 10, purchase iş kuralı 8).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness, withInvoiceAddress } from './http-harness.ts'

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
          roles: [role],
        })
      ).id
    )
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

  it('KDV satır satır yuvarlanır: siparişle faturasının vergisi ve toplamı aynıdır (iş kuralı 2)', async () => {
    const line = { variantId: app.variantId, qty: '1', unitPrice: '0.33' }
    const o = await app.sale({ invoicePolicy: 'ordered', lines: [line, line, line] })
    const order = await app.q<{ totals: { tax: string; total: string } }>('sales.get-order.v1', { id: o.id })
    const invoice = await app.getInvoice((await app.invoiceSale(o.id)).invoiceId)
    // Satır başına 0,066 → 0,07; toplamdan yuvarlansaydı 0,20 olurdu.
    expect(invoice.totals).toMatchObject({ subtotal: '0.99', tax: '0.21', total: '1.20' })
    expect(order.totals).toMatchObject({ tax: '0.21', total: '1.20' })
    const posted = await app.post(invoice.id)
    expect(posted.totals.total).toBe('1.20')
    await app.drain()
  })

  it('sevk emri siparişte seçilen depodan açılır; seçilmezse ana depodan', async () => {
    const warehouse = (code: string, name: string) =>
      app.run<{ id: string; version: number }>('stock.create-warehouse.v1', { code, name })
    const branch = await warehouse('SUBE', 'Şube')
    const warehouseOf = async (id: string) =>
      (
        await app.q<Array<{ warehouseId: string }>>('stock.list-transfers-by-source.v1', { type: 'sales.order', id })
      )[0]!.warehouseId
    const main = await warehouseOf((await app.sale()).id)
    const o = await app.sale({ warehouseId: branch.id })
    expect(main).not.toBe(branch.id)
    expect(await warehouseOf(o.id)).toBe(branch.id)
    expect((await app.getSale(o.id)) as unknown as { warehouseId: string }).toMatchObject({ warehouseId: branch.id })
    await expect(app.sale({ warehouseId: '01ARZ3NDEKTSV4RRFFQ69G5FAV' })).rejects.toThrow()
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    expect((await client.request('GET', '/sales/orders/new')).text).toContain('Sevk deposu')
  })

  it('faturası kesinleşmeyen sevk finansta listelenir, kesinleşince düşer (finance iş kuralı 4)', async () => {
    const o = await app.sale()
    const [first, second] = [await move('sales.order', o.id, '4'), await move('sales.order', o.id, '6')]
    const open = async () =>
      (
        await app.q<{ available: boolean; rows: Array<{ dispatchNo: string; sourceNo: string; overdue: boolean }> }>(
          'finance.list-uninvoiced-dispatches.v1',
          {}
        )
      ).rows
        .filter((r) => r.sourceNo === o.number)
        .map((r) => r.dispatchNo)
    expect(await open()).toEqual([first, second])
    const { invoiceId } = await app.invoiceSale(o.id)
    // Taslak fatura düzenlenmiş sayılmaz.
    expect(await open()).toEqual([first, second])
    const draft = await app.getInvoice(invoiceId)
    expect(draft.lines[0]!.qty).toBe('10')
    await app.post(invoiceId)
    await app.drain()
    expect(await open()).toEqual([])
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    expect((await client.request('GET', '/finance/workspace')).text).toContain('7 günü geçen faturasız sevk')
    expect((await client.request('GET', '/finance/reports/dispatches')).status).toBe(200)
  })

  it('taslak silinince yeniden faturalanır; açık taslak varken sipariş iptal edilemez', async () => {
    const o = await app.sale({ invoicePolicy: 'ordered' })
    const first = await app.invoiceSale(o.id)
    expect((await app.getInvoice(first.invoiceId)).lines[0]!.qty).toBe('10')
    const cancel = async () =>
      app.run('sales.cancel-order.v1', { id: o.id, version: (await app.getSale(o.id)).version, reason: 'Vazgeçildi' })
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
      app.run('purchase.cancel-order.v1', {
        id: o.id,
        version: (await getPurchase(o.id)).version,
        reason: 'Vazgeçildi',
      })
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

  // --- İadeden iade faturası (sales iş kuralı 10, purchase iş kuralı 8) ---

  type Return = { id: string; number: string; status: string; version: number }
  type ReturnInvoicing = { canInvoice: boolean; invoices: Array<{ id: string; status: string }> }
  type OpenedReturn = { invoiceIds: string[]; created: boolean }

  /** Verilen miktarları ayrı ayrı sevk edip faturalar ve faturaları kesinleştirir. */
  const soldAndInvoiced = async (...parts: string[]) => {
    const o = await app.sale()
    const invoices: string[] = []
    for (const part of parts) {
      await move('sales.order', o.id, part)
      const { invoiceId } = await app.invoiceSale(o.id)
      await app.post(invoiceId)
      await app.drain()
      invoices.push(invoiceId)
    }
    return { o, invoices }
  }
  const returnSale = async (o: Order, qty: string, over: Record<string, unknown> = {}) => {
    const r = await app.run<Return>('sales.create-return.v1', {
      orderId: o.id,
      lines: [{ orderLineId: o.lines[0]!.id, qty }],
      ...over,
    })
    return app.run<Return>('sales.confirm-return.v1', { id: r.id, version: r.version })
  }
  const invoiceReturn = (id: string, as?: string) => app.run<OpenedReturn>('sales.invoice-return.v1', { id }, as)
  const returnInvoicing = (id: string, as?: string) =>
    app.q<ReturnInvoicing>('sales.get-return-invoicing.v1', { id }, as)
  type Linked = Invoice & { type: string; returnOfInvoiceId: string; source: { type: string; id: string } }

  it('satış iadesi: 6 ve 4 olarak faturalanmış siparişten 8 iade iki faturaya dağıtılır; ikinci taslak açılmaz', async () => {
    const { o, invoices } = await soldAndInvoiced('6', '4')
    const r = await returnSale(o, '8')
    expect(await returnInvoicing(r.id)).toEqual({ canInvoice: true, invoices: [] })
    const opened = await invoiceReturn(r.id)
    expect(opened.created).toBe(true)
    const drafts = (await Promise.all(opened.invoiceIds.map(app.getInvoice))) as Linked[]
    expect(drafts.map((d) => [d.type, d.returnOfInvoiceId, d.lines[0]!.qty])).toEqual([
      ['sale_return', invoices[0], '6'],
      ['sale_return', invoices[1], '2'],
    ])
    expect(drafts[0]).toMatchObject({
      status: 'draft',
      notes: `İade: ${r.number}, sipariş: ${o.number}`,
      source: { type: 'sales.return', id: r.id },
      totals: { subtotal: '600.00', tax: '120.00', total: '720.00' },
    })
    expect(await invoiceReturn(r.id)).toEqual({ invoiceIds: opened.invoiceIds, created: false })
    expect((await returnInvoicing(r.id)).canInvoice).toBe(false)

    // Silinen taslağın miktarı, kalan taslak kesinleşince yeniden faturalanabilir.
    await app.run('finance.delete-invoice.v1', { id: opened.invoiceIds[1] })
    const u = await app.run<Invoice>('finance.update-invoice.v1', {
      id: drafts[0]!.id,
      version: drafts[0]!.version,
      partnerId: app.customer,
      supplierInvoiceNo: 'DLT2026000000101',
    })
    await app.post(u.id)
    await app.drain()
    const again = await invoiceReturn(r.id)
    expect(again.invoiceIds).toHaveLength(1)
    expect((await app.getInvoice(again.invoiceIds[0]!)).lines[0]!.qty).toBe('2')

    // Siparişin ikinci iadesi yalnızca kendi miktarını alır; faturalanan miktar değişmez.
    const second = await returnSale(o, '1')
    const other = await invoiceReturn(second.id)
    expect((await app.getInvoice(other.invoiceIds[0]!)).lines[0]!.qty).toBe('1')
    expect((await app.getSale(o.id)).lines[0]!.qtyInvoiced).toBe('10')
  })

  it('satış iadesi: faturalanmadan dönen mal faturalanmaz; faturadan elle açılmış iade ikinci kez faturalanmaz', async () => {
    const o = await app.sale()
    await move('sales.order', o.id, '5')
    const early = await returnSale(o, '2')
    expect(await returnInvoicing(early.id)).toEqual({ canInvoice: false, invoices: [] })
    await expect(invoiceReturn(early.id)).rejects.toThrow(/iade faturası gerekmez/)
    const { invoiceId } = await app.invoiceSale(o.id)
    expect((await app.getInvoice(invoiceId)).lines[0]!.qty).toBe('3')
    const posted = await app.post(invoiceId)
    await app.drain()
    expect((await returnInvoicing(early.id)).canInvoice).toBe(false)
    const r = await returnSale(o, '3')
    expect((await returnInvoicing(r.id)).canInvoice).toBe(true)
    const line = (posted.lines[0] as unknown as { id: string }).id
    const manual = await app.run<Invoice>('finance.create-return-invoice.v1', {
      invoiceId,
      lines: [{ lineId: line, qty: '3' }],
    })
    expect((await returnInvoicing(r.id)).canInvoice).toBe(false)
    await expect(invoiceReturn(r.id)).rejects.toThrow(/zaten açılmış/)
    await app.run('finance.delete-invoice.v1', { id: manual.id })
    expect((await invoiceReturn(r.id)).created).toBe(true)
  })

  it('satış iadesi: taslak iade ve yerine ürün gönderimi faturalanmaz; finans izni olmayan açamaz', async () => {
    const { o } = await soldAndInvoiced('5')
    const draft = await app.run<Return>('sales.create-return.v1', {
      orderId: o.id,
      lines: [{ orderLineId: o.lines[0]!.id, qty: '1' }],
    })
    await expect(invoiceReturn(draft.id)).rejects.toThrow(/Yalnızca onaylı iadeden/)
    const swap = await returnSale(o, '1', { refundMethod: 'replacement' })
    expect((await returnInvoicing(swap.id)).canInvoice).toBe(false)
    await expect(invoiceReturn(swap.id)).rejects.toThrow(/Yerine ürün gönderimi/)

    const r = await returnSale(o, '1')
    const role = await app.run<{ id: string }>('base.create-role.v1', {
      name: 'İade görevlisi',
      permissions: [
        'sales.return.read',
        'sales.order.read',
        'sales.order.read-all',
        'contacts.partner.read',
        'product.product.read',
      ],
    })
    const user = await app.run<{ id: string }>('base.create-user.v1', {
      name: 'İade görevlisi',
      email: 'iade@acme.test',
      password: 'Katalog-Sifre-26X',
      roleIds: [role.id],
    })
    expect(await returnInvoicing(r.id, user.id)).toEqual({ canInvoice: false, invoices: [] })
    await expect(invoiceReturn(r.id, user.id)).rejects.toThrow(/finance\.invoice\.create/)
  })

  const returnedPurchase = async (parts: ReadonlyArray<readonly [string, string]>, qty: string) => {
    const o = await purchase()
    const bills: string[] = []
    for (const [part, no] of parts) {
      await move('purchase.order', o.id, part)
      const { invoiceId } = await billPurchase(o.id)
      await postBill(invoiceId, no)
      bills.push(invoiceId)
    }
    const d = await app.run<Return>('purchase.create-return.v1', {
      orderId: o.id,
      lines: [{ orderLineId: o.lines[0]!.id, qty }],
    })
    return { o, bills, r: await app.run<Return>('purchase.confirm-return.v1', { id: d.id, version: d.version }) }
  }

  it('satın alma: faturası gelmeden iade edilen mal faturalanacak miktardan düşer', async () => {
    const o = await purchase()
    await move('purchase.order', o.id, '100')
    const d = await app.run<Return>('purchase.create-return.v1', {
      orderId: o.id,
      lines: [{ orderLineId: o.lines[0]!.id, qty: '30' }],
    })
    const r = await app.run<Return>('purchase.confirm-return.v1', { id: d.id, version: d.version })
    await expect(app.run('purchase.bill-return.v1', { id: r.id })).rejects.toThrow(/iade faturası gerekmez/)
    const { invoiceId } = await billPurchase(o.id)
    const bill = await app.q<Invoice>('finance.get-vendor-bill.v1', { id: invoiceId })
    expect(bill.lines[0]!.qty).toBe('70')
  })

  it('satın alma iadesi: 60 ve 40 olarak faturalanmış siparişten 70 iade iki alış iade taslağı açar', async () => {
    const { bills, r } = await returnedPurchase(
      [
        ['60', 'TDR2026000000011'],
        ['40', 'TDR2026000000012'],
      ],
      '70'
    )
    const opened = await app.run<OpenedReturn>('purchase.bill-return.v1', { id: r.id })
    const drafts = (await Promise.all(opened.invoiceIds.map(getBill))) as Linked[]
    expect(drafts.map((d) => [d.type, d.returnOfInvoiceId, d.lines[0]!.qty, d.lines[0]!.netAmount])).toEqual([
      ['purchase_return', bills[0], '60', '1080.00'],
      ['purchase_return', bills[1], '10', '180.00'],
    ])
    expect(await app.run('purchase.bill-return.v1', { id: r.id })).toEqual({ ...opened, created: false })
    for (const d of drafts) await app.run('finance.post-vendor-bill.v1', { id: d.id, version: d.version })
    await app.drain()
    await expect(app.run('purchase.bill-return.v1', { id: r.id })).rejects.toThrow(/zaten açılmış/)
  })

  it('iade ekranları: düğme taslağa götürür; birden çok taslak iade ekranında listelenir', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const one = await soldAndInvoiced('5')
    const sr = await returnSale(one.o, '2')
    const pr = (await returnedPurchase([['30', 'TDR2026000000021']], '5')).r
    for (const [path, target] of [
      [`/sales/returns/${sr.id}`, '/finance/invoices/'],
      [`/purchase/returns/${pr.id}`, '/finance/bills/'],
    ] as const) {
      const page = await client.request('GET', path)
      expect(page.text).toContain('act-invoice')
      expect(page.text).toContain('İade faturası aç')
      const res = await client.request('POST', `${path}/actions/invoice`, { form: { _csrf: client.csrfToken } })
      expect(res.status).toBe(303)
      const location = res.headers.get('location')!
      expect(location).toContain(target)
      expect((await client.request('GET', location)).status).toBe(200)
      const after = await client.request('GET', path)
      expect(after.text).not.toContain('act-invoice')
      expect(after.text).toContain('Taslak iade faturasını aç')
      expect(after.text).toContain(location)
    }
    const split = await soldAndInvoiced('6', '4')
    const r = await returnSale(split.o, '10')
    const res = await client.request('POST', `/sales/returns/${r.id}/actions/invoice`, {
      form: { _csrf: client.csrfToken },
    })
    expect(res.headers.get('location')).toBe(`/sales/returns/${r.id}?saved=invoice`)
    const page = await client.request('GET', `/sales/returns/${r.id}?saved=invoice`)
    for (const i of (await returnInvoicing(r.id)).invoices) expect(page.text).toContain(`/finance/invoices/${i.id}`)
    expect(page.text).toContain('her fatura için ayrı')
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
      expect((await app.getSale(o.id)).lines[0]).toMatchObject({
        qtyDelivered: '10',
        qtyInvoiced: '6',
        qtyToInvoice: '4',
      })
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
      expect(await app.q('sales.get-order-invoicing.v1', { id: o.id })).toEqual({
        canInvoice: false,
        openInvoiceId: null,
      })
      await expect(app.invoiceSale(o.id)).rejects.toThrow(/Finans modülü kurulu değil/)
      const client = app.harness.client()
      await client.login(ADMIN.email, ADMIN.password)
      expect((await client.request('GET', `/sales/orders/${o.id}`)).text).not.toContain('Faturala<')

      // Onaylı iade de finance olmadan açılır; yalnızca iade faturası düğmesi yoktur.
      const supply = await app.run<Order>('purchase.create-order.v1', {
        supplierId: app.supplier,
        lines: [{ variantId: app.variantId, qty: '20', unitPrice: '20' }],
      })
      await app.run('purchase.confirm-order.v1', { id: supply.id, version: supply.version })
      for (const [type, id] of [
        ['purchase.order', supply.id],
        ['sales.order', o.id],
      ]) {
        const [t] = await app.q<Transfer[]>('stock.list-transfers-by-source.v1', { type, id })
        await app.run('stock.validate-transfer.v1', { id: t!.id, lines: [{ lineId: t!.lines[0]!.id, qtyDone: '10' }] })
        await app.drain()
      }
      // finance yokken fatura beklenmez: tamamı sevk edilen sipariş tamamlanır.
      expect((await app.getSale(o.id)).status).toBe('done')
      const d = await app.run<{ id: string; version: number }>('sales.create-return.v1', {
        orderId: o.id,
        lines: [{ orderLineId: o.lines[0]!.id, qty: '2' }],
      })
      await app.run('sales.confirm-return.v1', { id: d.id, version: d.version })
      expect(await app.q('sales.get-return-invoicing.v1', { id: d.id })).toEqual({ canInvoice: false, invoices: [] })
      await expect(app.run('sales.invoice-return.v1', { id: d.id })).rejects.toThrow(/Finans modülü kurulu değil/)
      expect((await client.request('GET', `/sales/returns/${d.id}`)).text).not.toContain('act-invoice')
    } finally {
      await app.harness.close()
    }
  }, 120_000)
})
