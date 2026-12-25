/**
 * finance modülü, ikinci dilim (Modül Kitapçığı finance): kasa ve banka hesapları, kasa fişi ve
 * virman (iş kuralı 13), tahsilat ve ödeme, FIFO kapatma ve avans (iş kuralı 8, kabul 4), elle
 * dağıtım, kapatmayı geri alma ve fatura iptali (iş kuralı 6), ters kayıt (iş kuralı 7),
 * RegisterPayment, izinler ve ekranlar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness, withInvoiceAddress } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const VKN = ['1234567808', '1234578925', '1234590042']

interface Invoice {
  id: string
  number: string
  status: string
  version: number
  residual: string
  paymentState: string | null
  installments: Array<{ residual: string }>
  settlements: Array<{ id: string; amount: string }>
}
interface Payment {
  id: string
  number: string
  status: string
  method: string
  version: number
  residual: string
  candidates: Array<{ docId: string; installmentId: string }>
  settlements: Array<{ id: string; amount: string; auto: boolean; fxDiff: string; debit: { docNo: string } }>
}
interface Account {
  id: string
  version: number
  balance: string | null
  movements?: { moves: Array<{ docType: string; amountIn: string; amountOut: string }> } | null
}
interface Entry {
  id: string
  number: string
  status: string
  version: number
}

describe('Finans · tahsilat, ödeme, kasa ve banka', () => {
  let harness: HttpHarness
  let companyId: string
  let taxOfficeId: string
  let vat20: string
  let supplier: string
  let cashbox: string
  let bank: string

  const run = <T>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(`finance.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) =>
    harness.query<T>(`finance.${name}.v1`, input, companyId, as)
  const partner = async (name: string, taxNumber: string, roles: string[]) =>
    withInvoiceAddress(
      harness,
      companyId,
      (
        await harness.dispatch<{ id: string }>(
          'contacts.create-partner.v1',
          { kind: 'company', name, countryCode: 'TR', taxNumber, taxOfficeId, roles },
          companyId
        )
      ).id
    )
  /** Test başına ayrı müşteri (yabancı firma: VKN denetimi yok). */
  let serial = 100000000
  const customer = async (name: string) =>
    withInvoiceAddress(
      harness,
      companyId,
      (
        await harness.dispatch<{ id: string }>(
          'contacts.create-partner.v1',
          { kind: 'company', name, countryCode: 'DE', foreignTaxId: `DE${++serial}`, roles: ['customer'] },
          companyId
        )
      ).id
    )
  /** KDV'siz tutar üzerinden %20 KDV'li kesinleşmiş satış faturası. */
  const invoice = async (partnerId: string, net: string, date: string, over: Record<string, unknown> = {}) => {
    const draft = await run<Invoice>('create-invoice', {
      partnerId,
      invoiceDate: date,
      dueDate: date,
      lines: [{ description: 'Hizmet', qty: '1', unitPrice: net, taxIds: [vat20] }],
      ...over,
    })
    return run<Invoice>('post-invoice', { id: draft.id, version: draft.version })
  }
  const getInvoice = (id: string) => q<Invoice>('get-invoice', { id })
  const receipt = (partnerId: string, amount: string, over: Record<string, unknown> = {}) =>
    run<Payment>('create-payment', {
      direction: 'in',
      partnerId,
      date: '2026-12-15',
      bankAccountId: bank,
      amount,
      ...over,
    })
  const post = (p: Payment) => run<Payment>('post-payment', { id: p.id, version: p.version })
  const balance = async (partnerId: string) =>
    (await q<{ balance: string; overdue: string }>('get-partner-balance', { partnerId })).balance
  const cash = async () => (await q<Account>('get-cashbox', { id: cashbox })).balance
  const bankBalance = async () => (await q<Account>('get-bank-account', { id: bank })).balance
  const entry = async (input: Record<string, unknown>) => {
    const e = await run<Entry>('create-cash-entry', { date: '2026-12-01', ...input })
    return run<Entry>('post-cash-entry', { id: e.id, version: e.version })
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'finance'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const taxes = await harness.query<
      Array<{
        id: string
        type: string
        scope: string
        isActive: boolean
        rate: { numerator: number; denominator: number }
      }>
    >('base.list-taxes.v1', {}, companyId)
    vat20 = taxes.find(
      (t) => t.type === 'vat' && t.isActive && t.scope === 'both' && t.rate.numerator * 5 === t.rate.denominator
    )!.id
    taxOfficeId = (await harness.query<Array<{ id: string }>>('base.list-tax-offices.v1', {}, companyId))[0]!.id
    supplier = await partner('Tedarik Metal A.Ş.', VKN[2]!, ['supplier'])
    cashbox = (await run<Account>('create-cashbox', { code: 'KASA-1', name: 'Merkez kasa' })).id
    bank = (
      await run<Account>('create-bank-account', {
        code: 'BNK-1',
        name: 'Ana hesap',
        iban: 'TR33 0006 1005 1978 6457 8413 26',
      })
    ).id
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('kasa ve banka kartı: kod tekil, IBAN denetlenir ve tekildir', async () => {
    await expect(run('create-cashbox', { code: 'KASA-1', name: 'İkinci' })).rejects.toThrow()
    await expect(
      run('create-bank-account', { code: 'BNK-2', name: 'Hatalı', iban: 'TR330006100519786457841327' })
    ).rejects.toThrow()
    await expect(
      run('create-bank-account', { code: 'BNK-2', name: 'Aynı', iban: 'TR330006100519786457841326' })
    ).rejects.toThrow()
  })

  it('kasa fişi ve virman bakiyeyi değiştirir; kasa eksiye düşemez, ayarla açılır (iş kuralı 13)', async () => {
    await entry({ type: 'in', cashboxId: cashbox, amount: '1000', description: 'Açılış' })
    const out = await run<Entry>('create-cash-entry', {
      type: 'out',
      date: '2026-12-02',
      cashboxId: cashbox,
      amount: '1500',
    })
    await expect(run('post-cash-entry', { id: out.id, version: out.version })).rejects.toThrow(/yetersiz/)
    // Açılıştan önceki güne çıkış, bugünkü bakiye yetse de o günü eksiye düşürür.
    await expect(entry({ type: 'out', date: '2026-11-30', cashboxId: cashbox, amount: '10' })).rejects.toThrow(
      /yetersiz/
    )
    const transfer = await entry({ type: 'transfer', cashboxId: cashbox, targetBankAccountId: bank, amount: '400' })
    expect(transfer.number).toMatch(/^KF-2026-\d{6}$/)
    expect([await cash(), await bankBalance()]).toEqual(['600.00', '400.00'])
    await run('cancel-cash-entry', { id: transfer.id, version: transfer.version, reason: 'Yanlış hesap' })
    expect([await cash(), await bankBalance()]).toEqual(['1000.00', '0.00'])
    await expect(
      run('create-cash-entry', { type: 'transfer', cashboxId: cashbox, targetCashboxId: cashbox, amount: '1' })
    ).rejects.toThrow()

    const before = await q<{ version: number }>('get-settings', {})
    const open = await run<{ version: number }>('update-settings', { version: before.version, allowNegativeCash: true })
    const posted = await run<Entry>('post-cash-entry', { id: out.id, version: out.version })
    expect(await cash()).toBe('-500.00')
    await run('cancel-cash-entry', { id: posted.id, version: posted.version, reason: 'Deneme' })
    await run('update-settings', { version: open.version, allowNegativeCash: false })
    expect((await harness.drainOutbox()).dead).toBe(0)
  })

  it('3 açık faturalı cariye gelen tahsilat FIFO ile en eski faturadan başlayarak kapatır; artan tutar avans kalır (kabul 4)', async () => {
    const c = await customer('Fifo Müşteri')
    // Kesinleşme sırası vade sırasıyla aynı değil.
    const late = await invoice(c, '300', '2026-12-03')
    const oldest = await invoice(c, '100', '2026-12-01')
    const middle = await invoice(c, '200', '2026-12-02')
    const first = await post(await receipt(c, '250'))
    expect(first.number).toMatch(/^TH-2026-\d{6}$/)
    expect(first.settlements.map((s) => [s.debit.docNo, s.amount, s.auto])).toEqual([
      [oldest.number, '120.00', true],
      [middle.number, '130.00', true],
    ])
    expect(await getInvoice(oldest.id)).toMatchObject({ residual: '0.00', paymentState: 'paid' })
    expect(await getInvoice(middle.id)).toMatchObject({ residual: '110.00', paymentState: 'partial' })
    expect((await getInvoice(late.id)).residual).toBe('360.00')

    const second = await post(await receipt(c, '500'))
    expect(second.residual).toBe('30.00')
    expect(await getInvoice(late.id)).toMatchObject({ residual: '0.00', paymentState: 'paid' })
    expect(await balance(c)).toBe('-30.00')
    const advances = await q<Payment[]>('list-payments', { direction: 'in', open: true, partnerId: c })
    expect(advances.map((p) => p.id)).toEqual([second.id])

    // Avans sonradan kesilen faturaya "Otomatik kapat" ile dağıtılır.
    const next = await invoice(c, '20', '2026-12-16')
    expect(next.residual).toBe('24.00')
    expect((await run<{ matched: number }>('reconcile-partner', { partnerId: c })).matched).toBe(1)
    expect((await getInvoice(next.id)).residual).toBe('0.00')
    expect((await q<Payment>('get-payment', { id: second.id })).residual).toBe('6.00')
    expect((await harness.drainOutbox()).dead).toBe(0)
  })

  it('elle dağıtım seçilen faturayı kapatır, artan avans kalır; açık tutarı ve toplamı aşan dağıtım reddedilir', async () => {
    const c = await customer('Elle Dağıtım')
    const a = await invoice(c, '100', '2026-12-01')
    const b = await invoice(c, '100', '2026-12-02')
    await expect(receipt(c, '500', { allocations: [{ invoiceId: b.id, amount: '121' }] })).rejects.toThrow()
    await expect(receipt(c, '50', { allocations: [{ invoiceId: b.id, amount: '60' }] })).rejects.toThrow()
    await expect(
      receipt(c, '100', { isAdvance: true, allocations: [{ invoiceId: b.id, amount: '60' }] })
    ).rejects.toThrow()
    const p = await post(await receipt(c, '100', { allocations: [{ invoiceId: b.id, amount: '60' }] }))
    expect(p.residual).toBe('40.00')
    expect((await getInvoice(a.id)).residual).toBe('120.00')
    const paid = await getInvoice(b.id)
    expect(paid).toMatchObject({ residual: '60.00' })
    expect(paid.installments.map((i) => i.residual)).toEqual(['60.00'])

    // Taslak planı, fatura araya giren tahsilatla kapanınca kesinleşmez.
    const stale = await receipt(c, '60', { allocations: [{ invoiceId: b.id, amount: '60' }] })
    await post(await receipt(c, '60', { allocations: [{ invoiceId: b.id, amount: '60' }] }))
    await expect(post(stale)).rejects.toThrow(/açık tutarı/)
    expect((await q<Payment>('get-payment', { id: stale.id })).status).toBe('draft')
  })

  it('kapatılmış fatura iptal edilemez; kapatma geri alınınca edilir (iş kuralı 6)', async () => {
    const c = await customer('Geri Alma')
    const i = await invoice(c, '100', '2026-12-01')
    const p = await post(await receipt(c, '120'))
    const cancel = async () =>
      run<Invoice>('cancel-invoice', { id: i.id, version: (await getInvoice(i.id)).version, reason: 'Hatalı' })
    await expect(cancel()).rejects.toThrow(/kapatmaları geri alın/)
    await run('undo-reconciliation', { id: p.settlements[0]!.id })
    expect((await q<Payment>('get-payment', { id: p.id })).residual).toBe('120.00')
    expect(await getInvoice(i.id)).toMatchObject({ residual: '120.00', paymentState: 'unpaid' })
    expect((await cancel()).status).toBe('cancelled')
    expect(await balance(c)).toBe('-120.00')
    await expect(run('undo-reconciliation', { id: p.settlements[0]!.id })).rejects.toThrow(/bulunamadı/)
  })

  it('tahsilat iptali kapatmaları geri alır; cariye ve bankaya ters kayıt yazar (iş kuralı 7)', async () => {
    const c = await customer('İptal Müşteri')
    const i = await invoice(c, '100', '2026-12-01')
    const before = await bankBalance()
    const p = await post(await receipt(c, '120'))
    expect(await balance(c)).toBe('0.00')
    await expect(run('cancel-payment', { id: p.id, version: p.version, reason: '' })).rejects.toThrow()
    const cancelled = await run<Payment>('cancel-payment', { id: p.id, version: p.version, reason: 'Mükerrer' })
    expect(cancelled).toMatchObject({ status: 'cancelled', number: p.number, residual: '0.00', settlements: [] })
    expect(await getInvoice(i.id)).toMatchObject({ residual: '120.00', paymentState: 'unpaid' })
    expect([await balance(c), await bankBalance()]).toEqual(['120.00', before])
    const statement = await q<{ entries: Array<{ docType: string }> }>('get-partner-statement', { partnerId: c })
    expect(statement.entries.map((e) => e.docType).sort()).toEqual(['invoice', 'payment', 'payment_cancel'])
    await expect(run('post-payment', { id: p.id, version: cancelled.version })).rejects.toThrow(/taslak/)
    expect((await harness.drainOutbox()).dead).toBe(0)
  })

  it('satıcıya ödeme alış faturasını kapatır; avans iadesi elle kapatılır, avans gecikmiş borç sayılmaz', async () => {
    const draft = await run<Invoice>('create-vendor-bill', {
      partnerId: supplier,
      invoiceDate: '2026-12-01',
      supplierInvoiceNo: 'T-1',
      lines: [{ description: 'Malzeme', qty: '1', unitPrice: '100', taxIds: [vat20] }],
    })
    const bill = await run<Invoice>('post-vendor-bill', { id: draft.id, version: draft.version })
    const pay = await post(
      await run<Payment>('create-payment', {
        direction: 'out',
        partnerId: supplier,
        date: '2026-12-02',
        cashboxId: cashbox,
        amount: '150',
      })
    )
    expect(pay).toMatchObject({ method: 'cash', residual: '30.00' })
    expect(pay.number).toMatch(/^OD-2026-\d{6}$/)
    expect((await q<Invoice>('get-vendor-bill', { id: bill.id })).paymentState).toBe('paid')
    expect(await q('get-partner-balance', { partnerId: supplier })).toMatchObject({ balance: '30.00', overdue: '0.00' })
    // Satıcı avansı iade eder: tahsilat otomatik kapanmaz, elle kapatılır.
    const refund = await post(await receipt(supplier, '30'))
    expect(refund.residual).toBe('30.00')
    const items = await q<Array<{ entryId: string; side: string }>>('get-open-items', { partnerId: supplier })
    const id = (side: string) => items.find((x) => x.side === side)!.entryId
    await expect(
      run('reconcile-entries', { debitEntryId: id('debit'), creditEntryId: id('credit'), amount: '31' })
    ).rejects.toThrow(/en çok/)
    await run('reconcile-entries', { debitEntryId: id('debit'), creditEntryId: id('credit') })
    expect(await q('get-open-items', { partnerId: supplier })).toEqual([])
    expect(await balance(supplier)).toBe('0.00')
  })

  it('RegisterPayment tek adımda kesinleştirir; aynı idempotency anahtarı ikinci kayıt açmaz', async () => {
    const c = await customer('Kaynak Müşteri')
    const pos = await run<Account>('create-bank-account', { code: 'POS-1', name: 'POS', type: 'pos' })
    const input = {
      direction: 'in',
      partnerId: c,
      date: '2026-12-15',
      bankAccountId: pos.id,
      amount: '75.50',
      source: { module: 'pos', type: 'pos.session', id: 'S1' },
      idempotencyKey: 'pos.session:S1:card',
    }
    const first = await run<Payment>('register-payment', input)
    expect(first).toMatchObject({ status: 'posted', method: 'credit_card', residual: '75.50' })
    expect((await run<Payment>('register-payment', input)).id).toBe(first.id)
    expect((await q<Account>('get-bank-account', { id: pos.id })).balance).toBe('75.50')
    // Karta iade POS alacağından düşer; kredi hesabından ödeme yapılamaz.
    const refund = await run<Payment>('register-payment', { ...input, amount: '15.50', direction: 'out', idempotencyKey: 'x' })
    expect(refund).toMatchObject({ status: 'posted', method: 'credit_card' })
    expect((await q<Account>('get-bank-account', { id: pos.id })).balance).toBe('60.00')
    const loan = await run<Account>('create-bank-account', { code: 'KRD-1', name: 'Kredi', type: 'loan' })
    await expect(run('register-payment', { ...input, bankAccountId: loan.id, direction: 'out', idempotencyKey: 'y' })).rejects.toThrow()
  })

  it('döviz: tahsilat yalnızca kendi para birimindeki faturayı kapatır; 1.000 EUR 35 → 36 kurda 1.000 TL kur farkı hesaplanır', async () => {
    for (const [date, rate] of [
      ['2026-12-01', '35'],
      ['2026-12-15', '36'],
    ])
      for (const type of ['buying', 'selling'])
        await harness.dispatch('base.set-currency-rate.v1', { currencyCode: 'EUR', date, type, rate }, companyId)
    const c = await customer('Döviz Müşteri')
    const i = await invoice(c, '1000', '2026-12-01', {
      currencyCode: 'EUR',
      lines: [{ description: 'İhracat', qty: '1', unitPrice: '1000' }],
    })
    expect((await post(await receipt(c, '50'))).settlements).toEqual([])
    const eur = await run<Account>('create-bank-account', { code: 'BNK-EUR', name: 'Euro hesabı', currencyCode: 'EUR' })
    const p = await post(await receipt(c, '1000', { bankAccountId: eur.id }))
    expect(p.settlements).toMatchObject([{ amount: '1000.00', fxDiff: '1000.00' }])
    expect((await getInvoice(i.id)).paymentState).toBe('paid')
    // Kur farkı cariye yazılmaz: yerel bakiyede (50 TL avansla birlikte) görünür.
    expect(await balance(c)).toBe('-1050.00')
  })

  it('ekranlar: faturadan tahsilat, dağıtım, kesinleştirme, kasa, banka, fiş, ayar ve cari kapatma', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const send = (path: string, form: Record<string, string>) =>
      client.request('POST', path, { form: { _csrf: client.csrfToken, ...form } })
    const c = await customer('Ekran Müşteri')
    const i = await invoice(c, '100', '2026-12-01')
    expect((await client.request('GET', `/finance/invoices/${i.id}`)).text).toContain('Tahsil et')
    const prefilled = await client.request('GET', `/finance/receipts/new?invoice=${i.id}`)
    expect(prefilled.text).toContain(`alloc_${i.id}_`)
    expect(prefilled.text).toContain('120,00')
    const missing = await send('/finance/receipts', { partnerId: c, amount: '10' })
    expect(missing.status).toBe(422)
    expect(missing.text).toContain('bir kasa ya da banka hesabı seçin')
    const created = await send('/finance/receipts', {
      partnerId: c,
      amount: '120,00',
      date: '2026-12-15',
      account: `bank:${bank}`,
      [`alloc_${i.id}_`]: '120,00',
    })
    expect(created.status).toBe(303)
    const id = /\/finance\/receipts\/([^/?]+)/.exec(created.headers.get('location')!)![1]!
    let doc = await q<Payment>('get-payment', { id })
    const tooMuch = await send(`/finance/receipts/${id}`, {
      version: String(doc.version),
      partnerId: c,
      amount: '120',
      date: '2026-12-15',
      account: `bank:${bank}`,
      [`alloc_${i.id}_${doc.candidates[0]!.installmentId}`]: '999',
    })
    expect(tooMuch.status).toBe(422)
    expect(tooMuch.text).toContain('dağıtım toplamı tutarı aşıyor')
    expect((await send(`/finance/receipts/${id}/actions/post`, { version: String(doc.version) })).status).toBe(303)
    doc = await q<Payment>('get-payment', { id })
    expect(doc).toMatchObject({ status: 'posted', residual: '0.00' })
    const settlement = doc.settlements[0]!.id
    expect((await client.request('GET', `/finance/invoices/${i.id}`)).text).toContain(doc.number)
    expect((await send(`/finance/receipts/${id}/settlements/${settlement}/undo`, {})).status).toBe(303)
    expect((await send(`/finance/partners/${c}/settle`, {})).headers.get('location')).toContain('saved=settled')
    expect((await getInvoice(i.id)).paymentState).toBe('paid')

    const saved = await send('/finance/cashboxes', {
      code: 'KASA-2',
      name: 'Şube',
      currencyCode: 'TRY',
      isActive: 'true',
    })
    expect(saved.status).toBe(303)
    const fis = await send('/finance/cash-entries', { type: 'in', account: `cashbox:${cashbox}`, amount: '10,50' })
    expect(fis.status).toBe(303)
    const entryPath = fis.headers.get('location')!.split('?')[0]!
    const settings = await q<{ version: number }>('get-settings', {})
    expect((await send('/finance/settings', { version: String(settings.version), autoReconcile: 'true' })).status).toBe(
      303
    )
    for (const path of [
      '/finance/workspace',
      '/finance/receipts',
      '/finance/receipts?open=1',
      '/finance/receipts/new',
      `/finance/receipts/${id}`,
      '/finance/payments',
      '/finance/payments/new',
      '/finance/cashboxes',
      '/finance/cashboxes/new',
      `/finance/cashboxes/${cashbox}?from=2026-12-02`,
      '/finance/bank-accounts',
      '/finance/bank-accounts/new',
      `/finance/bank-accounts/${bank}`,
      '/finance/cash-entries',
      '/finance/cash-entries?type=transfer',
      '/finance/cash-entries/new',
      entryPath,
      '/finance/settings',
      `/finance/partners/${c}`,
      `/finance/invoices/${i.id}`,
    ]) {
      const res = await client.request('GET', path)
      expect(res.status, path).toBe(200)
      expect(res.text, path).not.toMatch(/@!component|@include|@let/)
    }
    const csv = await client.request('GET', '/finance/receipts/export')
    expect(csv.text).toContain('Dağıtılmamış')
  })

  it('izinler: kasa yalnızca sorumlusuna görünür, banka bakiyesi ayrı izindir, bankaya dokunan fiş banka izni ister', async () => {
    const other = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'Kasa Sorumlusu', email: 'kasa@acme.test', password: 'Uzun-Parola-2026' },
      companyId
    )
    const list = await q<Array<Account & { code: string; name: string }>>('list-cashboxes', {})
    const target = list.find((x) => x.id === cashbox)!
    const admin = (await harness.query<Array<{ id: string; email: string }>>('base.list-users.v1', {}, companyId)).find(
      (u) => u.email === ADMIN.email
    )!
    await run('update-cashbox', {
      id: cashbox,
      version: target.version,
      code: target.code,
      name: target.name,
      responsibleUserId: admin.id,
    })
    const role = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      {
        name: 'Kasiyer',
        permissions: ['finance.workspace.read', 'finance.cash.read', 'finance.cash.manage', 'finance.bank.read'],
      },
      companyId
    )
    await harness.dispatch('base.set-user-roles.v1', { userId: other.id, roleIds: [role.id] }, companyId)
    const codes = (await q<Array<{ code: string }>>('list-cashboxes', {}, other.id)).map((x) => x.code)
    expect(codes).toEqual(['KASA-2'])
    await expect(q('get-cashbox', { id: cashbox }, other.id)).rejects.toThrow(/bulunamadı/)
    expect(await q('get-bank-account', { id: bank }, other.id)).toMatchObject({ balance: null, movements: null })
    await expect(run('create-cash-entry', { type: 'in', bankAccountId: bank, amount: '5' }, other.id)).rejects.toThrow(
      /izniniz yok/
    )
  })
})
