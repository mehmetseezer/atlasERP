/**
 * accounting modülü, ikinci dilim (Modül Kitapçığı accounting, iş kuralları 4–7): finans olaylarından fiş
 * (kabul 2), hesap belirleme kuralı ve yeniden işleme (kabul 3), iptalde ters fiş (kabul 4), kilitli döneme
 * gelen olay (kabul 5) ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Doc {
  id: string
  number: string
  version: number
}
interface Entry extends Doc {
  status: string
  date: string
  type: string
  totalDebit: string
  totalCredit: string
  source: { event: string; no: string }
  reversalOf: { id: string } | null
  lines: Array<{ accountCode: string; debit: string; credit: string; partnerId: string | null; documentNo: string }>
}
interface PostingEvent {
  id: string
  version: number
  status: string
  error: string
  eventType: string
  date: string
}
interface Rule {
  id: string
  version: number
  accountRole: string
  accountCode: string
  priority: number
}
interface Period {
  id: string
  name: string
  version: number
}

describe('Genel muhasebe · finans olaylarından fiş', () => {
  let harness: HttpHarness
  let companyId: string
  let customer: string
  let supplier: string
  let bank: string
  let pos: string
  let cashbox: string
  let saleVat: string
  let purchaseVat: string
  let shirts: string
  let shirt: string
  let freight: string
  let web: CookieClient

  const run = <T>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(`accounting.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) =>
    harness.query<T>(`accounting.${name}.v1`, input, companyId, as)
  const fin = <T = Doc>(name: string, input: unknown) => harness.dispatch<T>(`finance.${name}.v1`, input, companyId)
  const settle = async () => {
    const r = await harness.drainOutbox()
    expect(r).toMatchObject({ retried: 0, dead: 0 })
  }
  const entriesOf = (id: string, type = 'invoice') =>
    q<Entry[]>('get-entries-by-source', { module: 'finance', type, id })
  const eventsOf = (id: string, type = 'invoice') =>
    q<PostingEvent[]>('list-posting-events', { source: { module: 'finance', type, id } })
  const flat = (e: Entry) => e.lines.map((l) => [l.accountCode, l.debit, l.credit])
  const post = async (name: string, doc: Doc) => {
    const posted = await fin(name, { id: doc.id, version: doc.version })
    await settle()
    return posted
  }
  const sale = async (over: Record<string, unknown> = {}, line: Record<string, unknown> = {}) =>
    post(
      'post-invoice',
      await fin('create-invoice', {
        partnerId: customer,
        invoiceDate: '2026-06-10',
        dueDate: '2026-06-10',
        lines: [{ description: 'Danışmanlık', qty: '1', unitPrice: '10000', taxIds: [saleVat], ...line }],
        ...over,
      })
    )
  const period = async (name: string) =>
    (await q<Array<{ periods: Period[] }>>('list-fiscal-years', {})).flatMap((y) => y.periods).find((p) => p.name === name)!
  const rules = () => q<Rule[]>('list-mapping-rules', {})
  const toggle = async (role: string, isActive: boolean) => {
    const r = (await rules()).find((x) => x.accountRole === role)!
    const { id, version, accountRole, accountCode } = r
    await run('update-mapping-rule', { id, version, accountRole, accountCode, isActive })
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'accounting'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const partner = async (name: string, taxId: string, role: string) =>
      withInvoiceAddress(
        harness,
        companyId,
        (
          await harness.dispatch<{ id: string }>(
            'contacts.create-partner.v1',
            { kind: 'company', name, countryCode: 'DE', foreignTaxId: taxId, roles: [role] },
            companyId
          )
        ).id
      )
    customer = await partner('Nordwind GmbH', 'DE100000001', 'customer')
    supplier = await partner('Südwerk GmbH', 'DE100000002', 'supplier')
    bank = (await fin('create-bank-account', { code: 'BNK-1', name: 'Vadesiz TL' })).id
    pos = (await fin('create-bank-account', { code: 'POS-1', name: 'POS', type: 'pos' })).id
    cashbox = (await fin('create-cashbox', { code: 'KASA-1', name: 'Merkez kasa' })).id
    const taxes = await harness.query<
      Array<{ id: string; type: string; scope: string; isActive: boolean; rateText: string }>
    >('base.list-taxes.v1', {}, companyId)
    const vat = (scope: string) =>
      taxes.find((t) => t.type === 'vat' && t.isActive && t.rateText === '%20' && [scope, 'both'].includes(t.scope))!.id
    saleVat = vat('sale')
    purchaseVat = vat('purchase')
    const clothing = await harness.dispatch<{ id: string }>(
      'product.create-category.v1',
      { code: 'GIYIM', name: 'Giyim' },
      companyId
    )
    shirts = (
      await harness.dispatch<{ id: string }>(
        'product.create-category.v1',
        { code: 'GOMLEK', name: 'Gömlek', parentId: clothing.id },
        companyId
      )
    ).id
    const product = async (input: Record<string, unknown>) => {
      const p = await harness.dispatch<Doc & { variants: Array<{ id: string }> }>(
        'product.create-product.v1',
        { uomCode: 'C62', ...input },
        companyId
      )
      return p.variants[0]!.id
    }
    shirt = await product({ name: 'Keten gömlek', type: 'stockable', categoryId: shirts })
    freight = await product({ name: 'Nakliye', type: 'service' })
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
  })
  afterAll(() => harness?.close())

  it('mali yılı açılmamış tarihteki belge engellenmez; olay eşlenemez, yıl açılınca yeniden işlenir', async () => {
    const early = await sale()
    expect(await entriesOf(early.id)).toEqual([])
    expect(await eventsOf(early.id)).toMatchObject([{ status: 'failed', error: '2026 mali yılı açılmamış' }])
    const home = await web.get('/accounting/workspace')
    expect(home.text).toContain('Eşlenemeyen olay')
    expect(home.text).toContain('Muhasebe henüz başlatılmadı')

    // İptal fişleri bugünün tarihini alır; içinde bulunulan yıl da açık olmalı.
    for (let year = 2026; year <= Math.max(2026, new Date().getFullYear()); year++)
      await run('open-fiscal-year', { year, costSet: '7A' })
    expect((await rules()).find((r) => r.accountRole === 'customer')!.accountCode).toBe('120')
    expect(await run('reprocess-posting-events', {})).toEqual({ posted: 1, failed: 0, skipped: 0 })
    expect(await entriesOf(early.id)).toHaveLength(1)
  })

  it('satış faturası 120/600/391 fişini üretir; aynı olay ikinci kez gelirse yeni fiş oluşmaz (kabul 2)', async () => {
    const invoice = await sale()
    const [entry, ...rest] = await entriesOf(invoice.id)
    expect(rest).toEqual([])
    expect(flat(entry!)).toEqual([
      ['120', '12000.00', '0.00'],
      ['600', '0.00', '10000.00'],
      ['391', '0.00', '2000.00'],
    ])
    expect(entry).toMatchObject({ status: 'posted', date: '2026-06-10', source: { no: invoice.number } })
    expect(entry!.lines[0]).toMatchObject({ partnerId: customer, documentNo: invoice.number })
    await expect(
      run('reverse-journal-entry', { id: entry!.id, version: entry!.version, reason: 'x' })
    ).rejects.toThrow(/kaynak belgeyi iptal edin/)

    const payload = postedPayload('TEKRAR-1', '2026-06-11')
    const name = 'finance.invoice-posted.v1'
    await harness.deliverEvent(name, payload, companyId, 'olay-tekrar')
    await harness.deliverEvent(name, payload, companyId, 'olay-tekrar')
    expect(await entriesOf('TEKRAR-1')).toHaveLength(1)
    expect(await eventsOf('TEKRAR-1')).toHaveLength(1)
  })

  /** Finansta kaydı olmayan, doğrudan gönderilen olay */
  function postedPayload(id: string, date: string) {
    return {
      invoiceId: id,
      invoiceNo: `SF-${id}`,
      direction: 'out',
      type: 'sale',
      partnerId: customer,
      invoiceDate: date,
      dueDate: date,
      currencyCode: 'TRY',
      rate: '1',
      supplierInvoiceNo: '',
      returnOfInvoiceId: null,
      source: null,
      totals: {
        subtotal: '100.00',
        discount: '0.00',
        tax: '20.00',
        withholding: '0.00',
        total: '120.00',
        payable: '120.00',
        totalLocal: '120.00',
        payableLocal: '120.00',
      },
      taxes: [{ taxId: saleVat, type: 'vat', rate: '1/5', baseAmount: '100.00', amount: '20.00', withheldAmount: '0.00' }],
      lines: [
        {
          lineId: 'l1',
          variantId: null,
          qty: '1',
          uomCode: 'C62',
          unitPrice: '100.00',
          netAmount: '100.00',
          taxAmount: '20.00',
          withheldAmount: '0.00',
          accountRole: 'service',
        },
      ],
    }
  }

  it('alış faturası, iadeler, tahsilat, POS, virman ve kasa fişi kendi hesaplarına yazılır', async () => {
    const bill = await post(
      'post-vendor-bill',
      await fin('create-vendor-bill', {
        partnerId: supplier,
        invoiceDate: '2026-06-12',
        dueDate: '2026-06-12',
        supplierInvoiceNo: 'SW-77',
        lines: [
          { variantId: shirt, qty: '2', unitPrice: '100', taxIds: [purchaseVat] },
          { variantId: freight, qty: '1', unitPrice: '50', taxIds: [purchaseVat] },
        ],
      })
    )
    const [purchase] = await entriesOf(bill.id)
    expect(flat(purchase!)).toEqual([
      ['153', '200.00', '0.00'],
      ['770', '50.00', '0.00'],
      ['191', '50.00', '0.00'],
      ['320', '0.00', '300.00'],
    ])
    expect(purchase!.lines[0]!.documentNo).toBe('SW-77')

    const pay = async (over: Record<string, unknown>) =>
      post('post-payment', await fin('create-payment', { date: '2026-06-13', amount: '100', ...over }))
    const cases: Array<[Record<string, unknown>, string, string[][]]> = [
      [{ direction: 'in', partnerId: customer, cashboxId: cashbox }, 'receipt', [['100', '100.00', '0.00'], ['120', '0.00', '100.00']]],
      [{ direction: 'in', partnerId: customer, bankAccountId: pos }, 'general', [['108', '100.00', '0.00'], ['120', '0.00', '100.00']]],
      [{ direction: 'out', partnerId: supplier, cashboxId: cashbox, amount: '40' }, 'payment', [['320', '40.00', '0.00'], ['100', '0.00', '40.00']]],
    ]
    for (const [input, type, lines] of cases) {
      const doc = await pay(input)
      const [entry] = await entriesOf(doc.id, 'payment')
      expect(entry!.type).toBe(type)
      expect(flat(entry!)).toEqual(lines)
    }

    const cashEntry = async (over: Record<string, unknown>) =>
      post('post-cash-entry', await fin('create-cash-entry', { date: '2026-06-14', amount: '10', ...over }))
    const transfer = await cashEntry({ type: 'transfer', bankAccountId: pos, targetBankAccountId: bank })
    expect(flat((await entriesOf(transfer.id, 'cash_entry'))[0]!)).toEqual([
      ['102', '10.00', '0.00'],
      ['108', '0.00', '10.00'],
    ])
    // Karşı hesabı belirsiz kasa fişinin varsayılan kuralı yoktur; kural eklenince işlenir.
    const out = await cashEntry({ type: 'out', cashboxId: cashbox, description: 'Kırtasiye' })
    const [event] = await eventsOf(out.id, 'cash_entry')
    expect(event).toMatchObject({ status: 'failed' })
    expect(event!.error).toContain('çıkış fişi karşı hesabı')
    await run('create-mapping-rule', { accountRole: 'cash_entry_out', accountCode: '770' })
    expect(await run('reprocess-posting-events', { ids: [event!.id] })).toMatchObject({ posted: 1 })
    expect(flat((await entriesOf(out.id, 'cash_entry'))[0]!)[0]).toEqual(['770', '10.00', '0.00'])
  })

  it('fişte seçilen karşılık hesabı belirler; mala dağıtılacak masraf faturası 157 hesabına yazılır (ADR-0071)', async () => {
    const cashEntry = async (type: string, purpose: string) => {
      const doc = await post('post-cash-entry', await fin('create-cash-entry', { date: '2026-06-14', amount: '10', type, purpose, cashboxId: cashbox }))
      return flat((await entriesOf(doc.id, 'cash_entry'))[0]!)
    }
    for (const [purpose, account] of [['tax', '360'], ['social_security', '361'], ['employee_advance', '196'], ['cash_shortage', '197']] as const)
      expect(await cashEntry('out', purpose), purpose).toEqual([[account, '10.00', '0.00'], ['100', '0.00', '10.00']])
    expect(await cashEntry('in', 'capital')).toEqual([['100', '10.00', '0.00'], ['501', '0.00', '10.00']])
    await expect(fin('create-cash-entry', { date: '2026-06-14', amount: '10', type: 'in', purpose: 'tax', cashboxId: cashbox })).rejects.toThrow()

    const lines = [{ description: 'Navlun', qty: '1', unitPrice: '500', taxIds: [], accountRole: 'landed' }]
    const bill = await post('post-vendor-bill', await fin('create-vendor-bill', { partnerId: supplier, invoiceDate: '2026-06-12', dueDate: '2026-06-12', supplierInvoiceNo: 'NV-1', lines }))
    expect(flat((await entriesOf(bill.id))[0]!)).toEqual([['157', '500.00', '0.00'], ['320', '0.00', '500.00']])
    await expect(fin('create-invoice', { partnerId: customer, invoiceDate: '2026-06-12', dueDate: '2026-06-12', lines })).rejects.toThrow()

    // Müşteriye satılan taşımanın nakliyeci faturası hizmet üretim maliyetidir (ADR-0075).
    const freight = [{ ...lines[0]!, accountRole: 'service_cost' }]
    const carried = await post('post-vendor-bill', await fin('create-vendor-bill', { partnerId: supplier, invoiceDate: '2026-06-12', dueDate: '2026-06-12', supplierInvoiceNo: 'NV-2', lines: freight }))
    expect(flat((await entriesOf(carried.id))[0]!)).toEqual([['740', '500.00', '0.00'], ['320', '0.00', '500.00']])
    await expect(fin('create-invoice', { partnerId: customer, invoiceDate: '2026-06-12', dueDate: '2026-06-12', lines: freight })).rejects.toThrow()
  })

  it('kuralı olmayan ürün kategorisinin faturası eşlenemez; kural eklenip yeniden işlenince fişi oluşur (kabul 3)', async () => {
    await toggle('sales_goods', false)
    const invoice = await sale({}, { variantId: shirt, description: undefined, unitPrice: '500' })
    const [event] = await eventsOf(invoice.id)
    expect(event).toMatchObject({ status: 'failed' })
    expect(event!.error).toMatch(/Satış geliri \(ticari mal\).*kuralı yok.*Gömlek/)
    expect(await entriesOf(invoice.id)).toEqual([])
    const page = await web.get('/accounting/posting-events')
    expect(page.text).toContain(invoice.number)
    expect((await web.get(`/finance/invoices/${invoice.id}`)).text).toContain('kuralı yok')

    // Üst kategoriye yazılan kural alt kategorideki ürünü de kapsar.
    const parent = (
      await harness.query<Array<{ id: string; code: string }>>('product.list-categories.v1', {}, companyId)
    ).find((c) => c.code === 'GIYIM')!.id
    await run('create-mapping-rule', { accountRole: 'sales_goods', accountCode: '602', productCategoryId: parent })
    await web.get('/accounting/posting-events')
    const done = await web.post(`/accounting/posting-events/${event!.id}/reprocess`)
    expect(done.status).toBe(303)
    const [entry] = await entriesOf(invoice.id)
    expect(flat(entry!)[1]).toEqual(['602', '0.00', '500.00'])
    await expect(run('reprocess-posting-events', { ids: [event!.id] })).rejects.toThrow(/zaten/)
  })

  it('kuraldaki hesap kullanılamaz olunca nedeni olayda görünür; kural değişince işlenir', async () => {
    const card = await fin('create-bank-account', { code: 'KK-1', name: 'Şirket kartı', type: 'credit_card' })
    // 309'un alt hesabı açılınca 309 kayıt almaz.
    await run('create-account', { code: '309.01', name: 'Kredi kartları' })
    const paid = await post(
      'post-payment',
      await fin('create-payment', { direction: 'out', partnerId: supplier, date: '2026-06-15', amount: '25', bankAccountId: card.id })
    )
    expect((await eventsOf(paid.id, 'payment'))[0]!.error).toMatch(/309 hesabı kullanılamıyor.*alt hesabı seçin/)
    const old = (await rules()).find((r) => r.accountRole === 'credit_card')!
    await run('update-mapping-rule', { id: old.id, version: old.version, accountRole: 'credit_card', accountCode: '309.01' })
    expect(await run('reprocess-posting-events', {})).toEqual({ posted: 1, failed: 0, skipped: 0 })
    expect(flat((await entriesOf(paid.id, 'payment'))[0]!)[1]).toEqual(['309.01', '0.00', '25.00'])
    const used = (await q<Array<{ id: string; code: string }>>('list-accounts', {})).find((a) => a.code === '309.01')!
    await expect(run('delete-account', { id: used.id })).rejects.toThrow()
  })

  it('fatura iptali asıl fişin ters fişini oluşturur; hesap bakiyeleri iptal öncesine döner (kabul 4)', async () => {
    const invoice = await sale()
    const cancelled = await fin('cancel-invoice', { id: invoice.id, version: invoice.version, reason: 'Hatalı müşteri' })
    expect(cancelled).toBeTruthy()
    await settle()
    const [original, reversal] = await entriesOf(invoice.id)
    expect(original).toMatchObject({ status: 'reversed' })
    expect(reversal).toMatchObject({
      status: 'posted',
      reversalOf: { id: original!.id },
      source: { event: 'finance.invoice-cancelled.v1' },
    })
    const balance = new Map<string, number>()
    for (const l of [...original!.lines, ...reversal!.lines])
      balance.set(l.accountCode, (balance.get(l.accountCode) ?? 0) + Math.round((Number(l.debit) - Number(l.credit)) * 100))
    expect([...balance.values()]).toEqual([0, 0, 0])
    const page = await web.get(`/finance/invoices/${invoice.id}`)
    expect(page.text).toContain('Muhasebe kaydı')
    expect(page.text).toContain(reversal!.number)
  })

  it('kilitli döneme doğrudan gönderilen olay eşlenemez; yumuşak kilitte kaynakta kesinleşmiş belge işlenir (kabul 5)', async () => {
    const lock = async (name: string, mode: string) => {
      const p = await period(name)
      await run('lock-period', { id: p.id, version: p.version, mode })
    }
    const name = 'finance.invoice-posted.v1'
    await lock('Mart 2026', 'full')
    await harness.deliverEvent(name, postedPayload('KILITLI', '2026-03-15'), companyId, 'olay-kilitli')
    const [event] = await eventsOf('KILITLI')
    expect(event).toMatchObject({ status: 'failed', error: 'Mart 2026 muhasebe dönemi kilitli' })
    expect(await entriesOf('KILITLI')).toEqual([])
    const p = await period('Mart 2026')
    await run('reopen-period', { id: p.id, version: p.version, reason: 'Gecikmiş fatura' })
    expect(await run('reprocess-posting-events', {})).toMatchObject({ posted: 1 })

    await lock('Nisan 2026', 'soft')
    await harness.deliverEvent(name, postedPayload('YUMUSAK', '2026-04-15'), companyId, 'olay-yumusak')
    expect(await entriesOf('YUMUSAK')).toHaveLength(1)
  })

  it('asıl fişi olmayan iptal eşlenemez; asıl olay kapsam dışı bırakılınca ters kayıt gerekmez', async () => {
    await harness.deliverEvent('finance.invoice-posted.v1', postedPayload('ESKI', '2025-12-30'), companyId, 'olay-eski')
    // `date` alanı eklenmeden önce yayımlanmış iptal olayı da okunur.
    const cancel = { invoiceId: 'ESKI', invoiceNo: 'SF-ESKI', direction: 'out', type: 'sale', partnerId: customer, reason: 'x', source: null }
    await harness.deliverEvent('finance.invoice-cancelled.v1', cancel, companyId, 'olay-eski-iptal')
    const events = await eventsOf('ESKI')
    expect(events.map((e) => e.status)).toEqual(['failed', 'failed'])
    const posted = events.find((e) => e.eventType === 'finance.invoice-posted.v1')!
    const cancelled = events.find((e) => e.eventType !== posted.eventType)!
    expect(cancelled.error).toContain('asıl belgenin fişi yok')
    await expect(run('skip-posting-event', { id: posted.id, version: posted.version, reason: '' })).rejects.toThrow()
    await web.get(`/accounting/posting-events/${posted.id}`)
    const skipped = await web.post(`/accounting/posting-events/${posted.id}/skip`, {
      version: String(posted.version),
      reason: 'Muhasebe başlamadan önce',
    })
    expect(skipped.status).toBe(303)
    expect(await run('reprocess-posting-events', {})).toEqual({ posted: 0, failed: 0, skipped: 1 })
  })

  it('kural kuralları: role uymayan koşul, çakışan kural ve kullanılamayan hesap reddedilir', async () => {
    const bad = [
      { accountRole: 'customer', accountCode: '120', productCategoryId: shirts },
      { accountRole: 'customer', accountCode: '120' },
      { accountRole: 'customer', accountCode: '12' },
      { accountRole: 'yok', accountCode: '120' },
      { accountRole: 'vat_output', accountCode: '391', taxId: 'yok' },
      { accountRole: 'cash_entry_in', accountCode: '679', eventType: 'finance.invoice-posted.v1' },
    ]
    for (const input of bad) await expect(run('create-mapping-rule', input), JSON.stringify(input)).rejects.toThrow()
    const usd = await run<Rule>('create-mapping-rule', { accountRole: 'customer', accountCode: '120', currencyCode: 'USD' })
    await run('delete-mapping-rule', { id: usd.id })
    expect(await run('load-default-mapping-rules', {})).toEqual({ added: 0 })
  })

  it('izinler: fiş görebilen kullanıcı kural yönetemez ve olay işleyemez', async () => {
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Muhasebeci', permissions: ['accounting.workspace.read', 'accounting.entry.read'] },
      companyId
    )
    const user = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'Muhasebeci', email: 'muhasebeci@acme.test', password: 'Muhasebe-Parola-1' },
      companyId
    )
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    expect(Array.isArray(await q('list-posting-events', {}, user.id))).toBe(true)
    await expect(q('list-mapping-rules', {}, user.id)).rejects.toThrow()
    await expect(run('reprocess-posting-events', {}, user.id)).rejects.toThrow()
    await expect(
      run('record-source-event', { eventId: 'x', eventType: 'finance.invoice-posted.v1', payload: {} }, user.id)
    ).rejects.toThrow()
  })

  it('ekranlar: kural listesi, yeni kural, olay listesi ve toplu yeniden işleme', async () => {
    const list = await web.get('/accounting/mapping-rules')
    expect(list.status).toBe(200)
    expect(list.text).toContain('Kategori: Giyim')
    await web.get('/accounting/mapping-rules/new')
    const bad = await web.post('/accounting/mapping-rules', { accountRole: 'customer', accountCode: '', priority: '0' })
    expect(bad.status).toBe(422)
    const created = await web.post('/accounting/mapping-rules', {
      accountRole: 'cash_entry_in',
      accountCode: '679',
      priority: '0',
      isActive: 'true',
    })
    expect(created.status).toBe(303)
    const show = await web.get(created.headers.get('location')!)
    expect(show.text).toContain('Kural kaydedildi')
    const id = created.headers.get('location')!.split('/').pop()!.split('?')[0]!
    expect((await web.post(`/accounting/mapping-rules/${id}/delete`)).status).toBe(303)
    expect((await web.post('/accounting/mapping-rules/defaults')).status).toBe(303)
    expect((await web.post('/accounting/posting-events/reprocess')).status).toBe(303)
    for (const status of ['failed', 'skipped', 'posted'])
      expect((await web.get(`/accounting/posting-events?status=${status}`)).status, status).toBe(200)
  })
})
