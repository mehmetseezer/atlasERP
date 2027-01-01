/**
 * finance modülü, üçüncü dilim (Modül Kitapçığı finance): satış ve alış iade faturası (iş kuralı 5),
 * asıl faturayla kapanma (iş kuralı 8), alacak ve borç yaşlandırması, para birimi bazında cari ekstre
 * ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness, withInvoiceAddress } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Invoice {
  id: string
  number: string
  type: string
  direction: string
  status: string
  paymentState: string | null
  version: number
  rate: string
  residual: string
  totals: { subtotal: string; tax: string; withholding: string; payable: string; payableLocal: string }
  lines: Array<{ id: string; qty: string; unitPrice: string }>
  returnOf: { id: string; number: string } | null
  returns: Array<{ id: string }>
  returnableLines: Array<{ lineId: string; qty: string; returnable: string; selected: string }>
  settlements: Array<{ id: string; amount: string; fxDiff: string }>
}
interface Aging {
  rows: Array<Record<string, string> & { oldestDays: number }>
  totals: Record<string, string>
}
interface Statement {
  currencyCode: string
  opening: string
  closing: string
  currencies: Array<{ currencyCode: string; closing: string }>
  entries: Array<{ debit: string; credit: string; balance: string }>
}

describe('Finans · iade faturası, yaşlandırma ve ekstre', () => {
  let harness: HttpHarness
  let companyId: string
  let taxOfficeId: string
  let vat20: string
  let bank: string
  let serial = 0

  const run = <T>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(name.includes('.') ? name : `finance.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) =>
    harness.query<T>(name.includes('.') ? name : `finance.${name}.v1`, input, companyId, as)
  // Geçerli VKN: ilk 9 hane + denetim hanesi
  const vkn = () => {
    const d = String(400000000 + ++serial * 137)
    let sum = 0
    for (let i = 0; i < 9; i++) {
      const t = (Number(d[i]) + 9 - i) % 10
      sum += t === 0 ? 0 : (t * 2 ** (9 - i)) % 9 || 9
    }
    return `${d}${(10 - (sum % 10)) % 10}`
  }
  const partner = async (name: string, roles = ['customer']) =>
    withInvoiceAddress(
      harness,
      companyId,
      (
        await run<{ id: string }>('contacts.create-partner.v1', {
          kind: 'company',
          name,
          countryCode: 'TR',
          taxNumber: vkn(),
          taxOfficeId,
          roles,
        })
      ).id
    )
  const line = (qty: string, unitPrice: string, over: Record<string, unknown> = {}) => ({
    description: 'Kalem',
    qty,
    unitPrice,
    taxIds: [vat20],
    ...over,
  })
  const sale = async (partnerId: string, lines: unknown[], over: Record<string, unknown> = {}) => {
    const d = await run<Invoice>('create-invoice', { partnerId, invoiceDate: '2026-12-01', lines, ...over })
    return run<Invoice>('post-invoice', { id: d.id, version: d.version })
  }
  const bill = async (partnerId: string, lines: unknown[], over: Record<string, unknown> = {}) => {
    const d = await run<Invoice>('create-vendor-bill', {
      partnerId,
      invoiceDate: '2026-12-01',
      supplierInvoiceNo: `TDR${++serial}`,
      lines,
      ...over,
    })
    return run<Invoice>('post-vendor-bill', { id: d.id, version: d.version })
  }
  const giveBack = (invoiceId: string, lines?: unknown[]) =>
    run<Invoice>('create-return-invoice', { invoiceId, invoiceDate: '2026-12-10', ...(lines ? { lines } : {}) })
  /** Satış iadesinde müşterinin fatura numarasını yazıp kesinleştirir. */
  const postReturn = async (d: Invoice & { partnerId?: string }) => {
    const u = await run<Invoice>('update-invoice', {
      id: d.id,
      version: d.version,
      partnerId: d.partnerId,
      invoiceDate: '2026-12-10',
      supplierInvoiceNo: 'MUS2026000000001',
    })
    return run<Invoice>('post-invoice', { id: u.id, version: u.version })
  }
  const receipt = async (partnerId: string, amount: string, date: string, over: Record<string, unknown> = {}) => {
    const p = await run<{ id: string; version: number }>('create-payment', {
      direction: 'in',
      partnerId,
      amount,
      date,
      bankAccountId: bank,
      ...over,
    })
    return run<{ id: string }>('post-payment', { id: p.id, version: p.version })
  }
  const balance = async (partnerId: string) =>
    (await q<{ balance: string }>('get-partner-balance', { partnerId, date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }) })).balance
  const get = (id: string) => q<Invoice>('get-invoice', { id })
  const aging = async (side: string, partnerId: string, asOf: string) =>
    q<Aging>('get-aging-report', { side, partnerId, asOf })
  const noDead = async () => expect((await harness.drainOutbox()).dead).toBe(0)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'purchase', 'finance'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    const taxes = await q<
      Array<{
        id: string
        type: string
        scope: string
        isActive: boolean
        rate: { numerator: number; denominator: number }
      }>
    >('base.list-taxes.v1', {})
    vat20 = taxes.find(
      (t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator
    )!.id
    taxOfficeId = (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    bank = (await run<{ id: string }>('create-bank-account', { code: 'BNK', name: 'Ana hesap' })).id
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('satış iadesi asıl faturadan açılır, müşteri fatura no ister, kesinleşince asıl faturayı kapatır', async () => {
    const c = await partner('İade Müşterisi')
    const s = await sale(c, [line('10', '100'), line('4', '50', { discount: '10' })])
    expect(s.totals.payable).toBe('1416.00')
    const first = s.lines[0]!.id
    const draft = await giveBack(s.id, [{ lineId: first, qty: '3' }])
    expect(draft).toMatchObject({ type: 'sale_return', direction: 'in', status: 'draft', returnOf: { id: s.id } })
    expect(draft.totals).toMatchObject({ subtotal: '300.00', tax: '60.00', payable: '360.00' })
    expect(draft.returnableLines.map((l) => [l.returnable, l.selected])).toEqual([
      ['10', '3'],
      ['4', '0'],
    ])
    await expect(run('post-invoice', { id: draft.id, version: draft.version })).rejects.toThrow(/Geçersiz girdi/)
    const posted = await postReturn({ ...draft, partnerId: c })
    expect(posted.number).toMatch(/^SIF-2026-\d{6}$/)
    expect(posted).toMatchObject({ paymentState: 'paid', residual: '0.00', settlements: [{ amount: '360.00' }] })
    expect(await get(s.id)).toMatchObject({
      residual: '1056.00',
      paymentState: 'partial',
      returns: [{ id: posted.id }],
    })
    expect(await balance(c)).toBe('1056.00')
    await noDead()
  })

  it('iade miktarı asıl miktarı aşamaz; taslak iade de miktarı ayırır, iptal ve silme geri verir', async () => {
    const c = await partner('Sınır Müşterisi')
    const s = await sale(c, [line('5', '100')])
    const id = s.lines[0]!.id
    await expect(giveBack(s.id, [{ lineId: id, qty: '6' }])).rejects.toThrow(/İade miktarları geçersiz/)
    await expect(giveBack(s.id, [{ lineId: id, qty: '0' }])).rejects.toThrow(/En az bir satırda/)
    const draft = await giveBack(s.id, [{ lineId: id, qty: '3' }])
    const rest = await giveBack(s.id)
    expect(rest.lines).toMatchObject([{ qty: '2' }])
    await expect(giveBack(s.id)).rejects.toThrow(/tamamı için iade/)
    await expect(
      run('save-return-lines', { id: draft.id, version: draft.version, lines: [{ lineId: id, qty: '4' }] })
    ).rejects.toThrow(/İade miktarları geçersiz/)
    await run('delete-invoice', { id: rest.id })
    const all = await run<Invoice>('save-return-lines', {
      id: draft.id,
      version: draft.version,
      lines: [{ lineId: id, qty: '5' }],
    })
    expect(all.totals.payable).toBe(s.totals.payable)
    await expect(
      run('save-invoice-lines', { id: all.id, version: all.version, lines: [line('1', '1')] })
    ).rejects.toThrow(/satır eklenmez/)
    const posted = await postReturn({ ...all, partnerId: c })
    expect(await get(s.id)).toMatchObject({ paymentState: 'paid' })
    // İadesi olan fatura, kapatma geri alınsa da iptal edilemez.
    await run('undo-reconciliation', { id: posted.settlements[0]!.id })
    const original = await get(s.id)
    const cancel = (i: Invoice) => run('cancel-invoice', { id: i.id, version: i.version, reason: 'Deneme' })
    await expect(cancel(original)).rejects.toThrow(/iadesi var/)
    await cancel(await get(posted.id))
    expect((await get(s.id)).returns).toEqual([])
    expect(await balance(c)).toBe('600.00')
    await cancel(await get(s.id))
    expect(await balance(c)).toBe('0.00')
    await noDead()
  })

  it('tevkifatlı faturanın iadesi ödenecek tutarı aynen geri alır; iadeden iade ve taslaktan iade açılmaz', async () => {
    const c = await partner('Tevkifat Müşterisi')
    const s = await sale(c, [line('1', '10000', { withholdingCode: '602' })])
    const d = await giveBack(s.id)
    expect(d.totals).toMatchObject({ tax: '2000.00', withholding: '1800.00', payable: '10200.00' })
    await expect(giveBack(d.id)).rejects.toThrow(/İade faturasından iade/)
    const draft = await run<Invoice>('create-invoice', { partnerId: c, lines: [line('1', '1')] })
    await expect(giveBack(draft.id)).rejects.toThrow(/kesinleşmiş/)
  })

  it('ödenmiş faturanın iadesi açık alacak kalır ve müşteriye ödemeyle kapanır', async () => {
    const c = await partner('Ödemiş Müşteri')
    const s = await sale(c, [line('2', '100')])
    await receipt(c, '240', '2026-12-05')
    const r = await postReturn({ ...(await giveBack(s.id, [{ lineId: s.lines[0]!.id, qty: '1' }])), partnerId: c })
    expect(r).toMatchObject({ paymentState: 'unpaid', residual: '120.00', settlements: [] })
    expect(await balance(c)).toBe('-120.00')
    expect((await aging('receivable', c, '2026-12-31')).rows).toMatchObject([
      { total: '0.00', unapplied: '120.00', net: '-120.00' },
    ])
    await receipt(c, '120', '2026-12-12', { direction: 'out' })
    expect(await get(r.id)).toMatchObject({ paymentState: 'paid' })
    expect((await aging('receivable', c, '2026-12-31')).rows).toEqual([])
  })

  it('alış iadesi bizim faturamızdır: tedarikçiyi borçlandırır, alış faturasını kapatır, satıcı faturası izinlerini kullanır', async () => {
    const v = await partner('İade Tedarikçisi', ['supplier'])
    const b = await bill(v, [line('10', '20')])
    await expect(run('create-return-invoice', { invoiceId: b.id })).rejects.toThrow(/bulunamadı/)
    const d = await run<Invoice>('create-vendor-return-invoice', {
      invoiceId: b.id,
      invoiceDate: '2026-12-09',
      lines: [{ lineId: b.lines[0]!.id, qty: '4' }],
    })
    expect(d).toMatchObject({ type: 'purchase_return', direction: 'out' })
    const posted = await run<Invoice>('post-vendor-bill', { id: d.id, version: d.version })
    expect(posted.number).toMatch(/^AIF-2026-\d{6}$/)
    expect((await q<Invoice>('get-vendor-bill', { id: b.id })).residual).toBe('144.00')
    expect(await balance(v)).toBe('-144.00')
    await expect(get(posted.id)).rejects.toThrow(/bulunamadı/)
    const list = await q<Invoice[]>('list-vendor-bills', { partnerId: v, type: 'purchase_return' })
    expect(list.map((x) => x.id)).toEqual([posted.id])
    await noDead()
  })

  it('siparişe bağlı faturanın iadesi siparişin faturalanan miktarını değiştirmez', async () => {
    const c = await partner('Sipariş Müşterisi')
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
    type Order = { id: string; version: number; lines: Array<{ id: string; qtyInvoiced: string }> }
    const variantId = p.variants[0]!.id
    const o = await run<Order>('sales.create-order.v1', {
      customerId: c,
      invoicePolicy: 'ordered',
      lines: [{ variantId, qty: '4', unitPrice: '100' }],
    })
    await run('sales.confirm-order.v1', { id: o.id, version: o.version })
    const source = { module: 'sales', type: 'sales.order', id: o.id }
    const s = await sale(c, [{ variantId, qty: '4', unitPrice: '100', source: { ...source, lineId: o.lines[0]!.id } }])
    await noDead()
    const r = await postReturn({ ...(await giveBack(s.id)), partnerId: c })
    await noDead()
    const invoiced = async () => (await q<Order>('sales.get-order.v1', { id: o.id })).lines[0]!.qtyInvoiced
    expect(await invoiced()).toBe('4')
    await run('undo-reconciliation', { id: r.settlements[0]!.id })
    const again = await get(r.id)
    await run('cancel-invoice', { id: again.id, version: again.version, reason: 'Deneme' })
    await noDead()
    expect(await invoiced()).toBe('4')
  })

  it('döviz: iade asıl faturanın kurunu kullanır, kur farkı doğmaz; ekstre para birimi bazında süzülür', async () => {
    for (const [date, rate] of [
      ['2026-12-01', '35'],
      ['2026-12-10', '36'],
    ])
      for (const type of ['buying', 'selling'])
        await harness.dispatch('base.set-currency-rate.v1', { currencyCode: 'EUR', date, type, rate }, companyId)
    const c = await partner('Döviz Müşterisi')
    const s = await sale(c, [line('10', '100', { taxIds: [] })], { currencyCode: 'EUR' })
    await sale(c, [line('1', '100')], { invoiceDate: '2026-12-03' })
    const r = await postReturn({ ...(await giveBack(s.id, [{ lineId: s.lines[0]!.id, qty: '4' }])), partnerId: c })
    expect(r).toMatchObject({ rate: s.rate, settlements: [{ amount: '400.00', fxDiff: '0.00' }] })
    const all = await q<Statement>('get-partner-statement', { partnerId: c, to: '2026-12-31' })
    expect(all).toMatchObject({ currencyCode: 'TRY', closing: '21120.00' })
    expect(all.currencies).toMatchObject([
      { currencyCode: 'EUR', closing: '600.00' },
      { currencyCode: 'TRY', closing: '120.00' },
    ])
    const eur = await q<Statement>('get-partner-statement', {
      partnerId: c,
      from: '2026-12-05',
      to: '2026-12-31',
      currencyCode: 'EUR',
    })
    expect(eur).toMatchObject({
      currencyCode: 'EUR',
      opening: '1000.00',
      closing: '600.00',
      entries: [{ debit: '0.00', credit: '400.00', balance: '600.00' }],
    })
  })

  it('yaşlandırma: dilimler, geçmiş tarih, avansın ayrı gösterilmesi ve net tutarın bakiyeye eşitliği', async () => {
    const c = await partner('Yaşlı Müşteri')
    const at = (d: string, amount: string) =>
      sale(c, [line('1', amount, { taxIds: [] })], { invoiceDate: d, dueDate: d })
    await at('2026-08-01', '1000')
    await at('2026-10-15', '200')
    await at('2026-11-15', '300')
    await at('2026-12-20', '400')
    await sale(c, [line('1', '500', { taxIds: [] })], { invoiceDate: '2026-12-21', dueDate: '2026-12-31' })
    await receipt(c, '600', '2026-12-22')
    await receipt(c, '50', '2026-12-23', { isAdvance: true })
    const [row] = (await aging('receivable', c, '2026-12-31')).rows
    expect(row).toMatchObject({
      notDue: '500.00',
      d30: '400.00',
      d60: '300.00',
      d90: '200.00',
      over90: '400.00',
      overdue: '1300.00',
      total: '1800.00',
      unapplied: '50.00',
      net: '1750.00',
      oldestDays: 152,
    })
    expect(await balance(c)).toBe(row!.net)
    expect(await q('get-partner-balance', { partnerId: c, date: '2026-12-31' })).toMatchObject({
      overdue: row!.overdue,
    })
    // Kasım sonu: aralık faturaları ve sonradan yapılan tahsilat yok.
    expect((await aging('receivable', c, '2026-11-30')).rows).toMatchObject([
      { notDue: '0.00', d30: '300.00', d60: '200.00', over90: '1000.00', unapplied: '0.00', total: '1500.00' },
    ])
    expect((await aging('payable', c, '2026-12-31')).rows).toEqual([])
    const v = await partner('Yaşlı Tedarikçi', ['supplier'])
    await bill(v, [line('1', '100')], { invoiceDate: '2026-11-01', dueDate: '2026-11-20' })
    expect((await aging('payable', v, '2026-12-31')).rows).toMatchObject([{ d60: '120.00', net: '120.00' }])
  })

  it('ekranlar: iade açma, miktar girme, liste, ödeme, yaşlandırma, ekstre ve dışa aktarma', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const send = (path: string, form: Record<string, string>) =>
      client.request('POST', path, { form: { _csrf: client.csrfToken, ...form } })
    const c = await partner('Ekran Müşterisi')
    const s = await sale(c, [line('3', '100')])
    await receipt(c, '360', '2026-12-02')
    expect((await client.request('GET', `/finance/invoices/${s.id}`)).text).toContain('İade faturası aç')
    const opened = await send(`/finance/invoices/${s.id}/actions/return`, { version: String(s.version) })
    expect(opened.status).toBe(303)
    const path = opened.headers.get('location')!.split('?')[0]!
    const id = path.split('/').pop()!
    const field = `qty_${s.lines[0]!.id}`
    const page = await client.request('GET', path)
    expect(page.text).toContain(field)
    expect(page.text).toContain('Müşterinin iade faturası no')
    expect(page.text).toContain(s.number)
    let doc = await get(id)
    const bad = await send(`${path}/return-lines`, { version: String(doc.version), [field]: '9' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('en çok 3 iade edilebilir')
    expect((await send(`${path}/return-lines`, { version: String(doc.version), [field]: '2' })).status).toBe(303)
    doc = await get(id)
    expect(doc.totals.payable).toBe('240.00')
    // Cari ve para birimi alanları kilitlidir, formda gönderilmez.
    const header = { version: String(doc.version), invoiceDate: '2026-12-15', supplierInvoiceNo: 'MUS1' }
    expect((await send(path, header)).status).toBe(303)
    doc = await get(id)
    expect((await send(`${path}/actions/post`, { version: String(doc.version) })).status).toBe(303)
    doc = await get(id)
    expect((await client.request('GET', path)).text).toContain(`/finance/payments/new?invoice=${id}`)
    const pay = await client.request('GET', `/finance/payments/new?invoice=${id}&side=sales`)
    expect(pay.text).toContain('240,00')
    expect((await client.request('GET', '/finance/returns')).text).toContain(doc.number)
    expect((await client.request('GET', '/finance/invoices')).text).not.toContain(doc.number)
    const manual = await send('/finance/bills', {
      isReturn: '1',
      partnerId: await partner('Elle Tedarikçi', ['supplier']),
      invoiceDate: '2026-12-12',
    })
    expect(manual.status).toBe(303)
    for (const p of [
      '/finance/workspace',
      '/finance/returns?type=sale_return',
      '/finance/returns?status=draft',
      '/finance/invoices/new?return=1',
      manual.headers.get('location')!,
      '/finance/aging',
      '/finance/aging?side=payable&asOf=2026-12-31',
      '/finance/partners',
      `/finance/partners/${c}?currency=TRY`,
      `/finance/invoices/${s.id}`,
    ]) {
      const res = await client.request('GET', p)
      expect(res.status, p).toBe(200)
      expect(res.text, p).not.toMatch(/@!component|@include|@let|@elseif/)
    }
    for (const [p, text] of [
      ['/finance/returns/export', 'Satış iade faturası'],
      ['/finance/aging/export?asOf=2026-12-31', '31–60 gün'],
      ['/finance/partners/export', 'Ekran Müşterisi'],
      [`/finance/partners/${c}/export`, 'Kapanış'],
    ] as const) {
      const res = await client.request('GET', p)
      expect(res.status, p).toBe(200)
      expect(res.text, p).toContain(text)
    }
  })

  it('izinler: iade listesi yalnızca rolün görebildiği tarafı gösterir', async () => {
    const user = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'Satın Alma', email: 'alis@acme.test', password: 'Uzun-Parola-2026' },
      companyId
    )
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Alış', permissions: ['finance.workspace.read', 'finance.vendor-bill.read', 'contacts.partner.read'] },
      companyId
    )
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    const client = harness.client()
    await client.login('alis@acme.test', 'Uzun-Parola-2026')
    const page = await client.request('GET', '/finance/returns')
    expect(page.status).toBe(200)
    expect(page.text).toContain('AIF-2026-')
    expect(page.text).not.toContain('SIF-2026-')
    expect((await client.request('GET', '/finance/aging')).status).toBe(403)

    // Siparişten fatura açan satın almacının finans çalışma alanı izni yoktur; faturayı yine açar (ADR-0071).
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [(await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Alış faturası', permissions: ['base.company.read', 'base.master-data.read', 'base.currency.read', 'base.tax.read', 'finance.vendor-bill.read', 'contacts.partner.read', 'product.product.read'] }, companyId)).id] }, companyId)
    await client.login('alis@acme.test', 'Uzun-Parola-2026')
    const [bill] = await harness.query<Array<{ id: string }>>('finance.list-vendor-bills.v1', {}, companyId)
    expect((await client.request('GET', `/finance/bills/${bill!.id}`)).status).toBe(200)
  })
})
