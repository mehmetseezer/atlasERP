/**
 * finance modülü, çek ve senet (Modül Kitapçığı finance, iş kuralları 7, 10, 11, 14 ve kabul 7; ADR-0021):
 * bordrolar, cari ve banka etkisi, muhasebe fişi, mükerrer kayıt, iptal, risk, bildirim, izinler ve ekranlar.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, withInvoiceAddress, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const TCKN = '10000000146'
const DUE = '2099-08-01'

interface Instrument {
  id: string
  state: string
  serialNo: string
  drawerName: string
  drawerTaxNo: string
  bankAccountId: string | null
  endorsedToPartnerId: string | null
  nextSlips: string[]
  moves: Array<{ toState: string; cancelled: boolean }>
}
interface Slip {
  id: string
  number: string
  status: string
  version: number
  total: string
  instruments: Instrument[]
  candidates: Instrument[]
  settlements: Array<{ amount: string }>
}
interface Entry {
  lines: Array<{ accountCode: string; debit: string; credit: string; partnerId: string | null; description: string }>
}

describe('Finans · çek ve senet', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let adminId: string
  let supplier: string
  let bank: string
  let cashbox: string
  let bankId: string
  let serial = 0

  const run = <T = Slip>(name: string, input: unknown, as?: string) =>
    harness.dispatch<T>(`finance.${name}.v1`, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) =>
    harness.query<T>(`finance.${name}.v1`, input, companyId, as)
  const acc = <T>(name: string, input: unknown) => harness.query<T>(`accounting.${name}.v1`, input, companyId)
  const partner = async (name: string, role: string) =>
    withInvoiceAddress(
      harness,
      companyId,
      (
        await harness.dispatch<{ id: string }>(
          'contacts.create-partner.v1',
          { kind: 'company', name, countryCode: 'DE', foreignTaxId: `DE${200000000 + ++serial}`, roles: [role] },
          companyId
        )
      ).id
    )
  const paper = (over: Record<string, unknown> = {}) => ({
    serialNo: `C${++serial}`,
    dueDate: DUE,
    amount: '1000',
    bankId,
    ...over,
  })
  const post = (s: Slip) => run('post-instrument-slip', { id: s.id, version: s.version })
  const cancel = (s: Slip) => run('cancel-instrument-slip', { id: s.id, version: s.version, reason: 'Yanlış kayıt' })
  const draft = (type: string, over: Record<string, unknown> = {}) =>
    run('create-instrument-slip', { direction: 'received', kind: 'cheque', type, date: '2026-06-10', ...over })
  const slip = async (type: string, over: Record<string, unknown> = {}) => post(await draft(type, over))
  /** Müşteriden portföye alınmış tek çek */
  const cheque = async (partnerId: string, over: Record<string, unknown> = {}) =>
    (await slip('receive', { partnerId, instruments: [paper(over)] })).instruments[0]!
  const get = (id: string) => q<Instrument>('get-instrument', { id })
  const balance = async (partnerId: string) => (await q<{ balance: string }>('get-partner-balance', { partnerId })).balance
  const bankBalance = async () => (await q<{ balance: string }>('get-bank-account', { id: bank })).balance
  const entries = async (s: Slip) => {
    expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
    const found = await acc<Entry[]>('get-entries-by-source', { module: 'finance', type: 'instrument_slip', id: s.id })
    return found.map((e) => e.lines.map((l) => [l.accountCode, l.debit, l.credit]))
  }
  const rows = <T>(sql: string) => {
    const db = new Database(harness.dbFile, { readonly: true })
    const found = db.prepare(sql).all() as T[]
    db.close()
    return found
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'accounting'] })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    supplier = await partner('Tedarik Metal', 'supplier')
    bank = (await run<{ id: string }>('create-bank-account', { code: 'BNK-1', name: 'Ana hesap', accountNo: '123456' })).id
    cashbox = (await run<{ id: string }>('create-cashbox', { code: 'KASA-1', name: 'Merkez kasa' })).id
    const lookups = await q<{ banks: Array<{ id: string }>; users: Array<{ id: string }> }>('get-treasury-lookups', {})
    bankId = lookups.banks[0]!.id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    adminId = rows<{ id: string }>('SELECT id FROM base_users')[0]!.id
    for (let year = 2026; year <= Math.max(2026, new Date().getFullYear()); year++)
      await harness.dispatch('accounting.open-fiscal-year.v1', { year, costSet: '7A' }, companyId)
  }, 120_000)
  afterAll(() => harness?.close())

  it('portföydeki çek bankaya tahsile verilir, karşılıksız çıkınca müşteriye borç geri yazılır (kabul 7)', async () => {
    const customer = await partner('Kabul Müşteri', 'customer')
    const received = await slip('receive', { partnerId: customer, instruments: [paper(), paper({ amount: '500' })] })
    expect(received).toMatchObject({ status: 'posted', total: '1500.00' })
    expect(received.number).toMatch(/^CS-2026-\d{6}$/)
    expect(await balance(customer)).toBe('-1500.00')
    const ids = received.instruments.map((i) => i.id)
    expect(await entries(received)).toEqual([
      [
        ['101', '1000.00', '0.00'],
        ['101', '500.00', '0.00'],
        ['120', '0.00', '1000.00'],
        ['120', '0.00', '500.00'],
      ].sort((a, b) => a[0]!.localeCompare(b[0]!)),
    ])

    const toBank = await slip('to_collection', { bankAccountId: bank, instrumentIds: ids })
    expect(await get(ids[0]!)).toMatchObject({ state: 'bank_collection', bankAccountId: bank })
    expect(await balance(customer)).toBe('-1500.00')
    expect(await bankBalance()).toBe('0.00')
    // Üç rol de varsayılanda 101'dir: hesap değişmez, fiş kesilmez.
    expect(await entries(toBank)).toEqual([])
    expect(
      await acc('list-posting-events', { source: { module: 'finance', type: 'instrument_slip', id: toBank.id } })
    ).toMatchObject([{ status: 'skipped' }])

    const bounced = await slip('bounced', { instrumentIds: [ids[0]!] })
    expect((await get(ids[0]!)).state).toBe('bounced')
    expect(await balance(customer)).toBe('-500.00')
    expect(await entries(bounced)).toEqual([[['120', '1000.00', '0.00'], ['101', '0.00', '1000.00']]])

    const collected = await slip('collected', { bankAccountId: bank, instrumentIds: [ids[1]!] })
    expect(await get(ids[1]!)).toMatchObject({ state: 'paid', nextSlips: [] })
    expect(await bankBalance()).toBe('500.00')
    expect(await entries(collected)).toEqual([[['102', '500.00', '0.00'], ['101', '0.00', '500.00']]])
    expect(rows("SELECT title FROM core_notifications WHERE kind = 'finance.instrument-bounced'")).toHaveLength(0)
    await cancel(collected)
    expect(await bankBalance()).toBe('0.00')
  })

  it('ciro edilen çek tedarikçi borcunu kapatır; karşılıksızda iki cari de düzelir, iptal hepsini geri alır', async () => {
    const customer = await partner('Ciro Müşteri', 'customer')
    const c = await cheque(customer)
    await expect(draft('endorse', { partnerId: customer, instrumentIds: [c.id] })).rejects.toThrow(/ciro edilemez/)
    const endorsed = await slip('endorse', { partnerId: supplier, instrumentIds: [c.id] })
    expect(await get(c.id)).toMatchObject({ state: 'endorsed', endorsedToPartnerId: supplier })
    expect(await balance(supplier)).toBe('1000.00')
    expect(await entries(endorsed)).toEqual([[['320', '1000.00', '0.00'], ['101', '0.00', '1000.00']]])

    const bounced = await slip('bounced', { instrumentIds: [c.id] })
    expect([await balance(customer), await balance(supplier)]).toEqual(['0.00', '0.00'])
    // Evrakın kendi kayıtları birbirini kapatır.
    expect(bounced.settlements.map((s) => s.amount)).toEqual(['1000.00', '1000.00'])
    expect(await entries(bounced)).toEqual([[['120', '1000.00', '0.00'], ['320', '0.00', '1000.00']]])

    await expect(cancel(endorsed)).rejects.toThrow(new RegExp(bounced.number))
    await cancel(bounced)
    expect(await get(c.id)).toMatchObject({ state: 'endorsed', endorsedToPartnerId: supplier })
    expect([await balance(customer), await balance(supplier)]).toEqual(['-1000.00', '1000.00'])
    expect(await entries(bounced)).toHaveLength(2)
    await cancel(endorsed)
    expect(await get(c.id)).toMatchObject({ state: 'portfolio', endorsedToPartnerId: null })
    expect(await balance(supplier)).toBe('0.00')
    expect((await get(c.id)).moves.map((m) => m.cancelled)).toEqual([false, true, true])
  })

  it('alınan çek açık faturayı kapatır; karşılıksız faturayı açmaz, yeni açık kalem yazar', async () => {
    const customer = await partner('Fatura Müşteri', 'customer')
    const invoice = await run<{ id: string; version: number }>('create-invoice', {
      partnerId: customer,
      invoiceDate: '2026-06-01',
      dueDate: '2026-06-01',
      lines: [{ description: 'Hizmet', qty: '1', unitPrice: '1000', taxIds: [] }],
    })
    await run('post-invoice', invoice)
    const c = await cheque(customer)
    const paid = () => q<{ residual: string }>('get-invoice', { id: invoice.id })
    expect((await paid()).residual).toBe('0.00')
    await slip('bounced', { instrumentIds: [c.id] })
    expect((await paid()).residual).toBe('0.00')
    expect(await balance(customer)).toBe('1000.00')
    // Yerine alınan çek, karşılıksızın borcunu kapatır.
    const again = await slip('receive', { partnerId: customer, instruments: [paper()] })
    expect(again.settlements.map((s) => s.amount)).toEqual(['1000.00'])
    expect(await balance(customer)).toBe('0.00')
  })

  it('verilen çek satıcı borcunu kapatır, bankadan ödenince para çıkar; senet kasadan ödenir', async () => {
    const seller = await partner('Çekli Tedarikçi', 'supplier')
    const issued = { direction: 'issued', partnerId: seller }
    await expect(draft('issue', { ...issued, instruments: [paper()] })).rejects.toThrow()
    const given = await slip('issue', { ...issued, bankAccountId: bank, instruments: [paper()] })
    expect(await balance(seller)).toBe('1000.00')
    expect(await entries(given)).toEqual([[['320', '1000.00', '0.00'], ['103', '0.00', '1000.00']]])
    const id = given.instruments[0]!.id
    expect(await q('get-instrument', { id })).toMatchObject({ accountNo: '123456', bankAccountId: bank })
    const before = Number(await bankBalance())
    await expect(
      draft('collected', { direction: 'issued', cashboxId: cashbox, instrumentIds: [id] })
    ).rejects.toThrow(/başka banka hesabından/)
    const paid = await slip('collected', { direction: 'issued', bankAccountId: bank, instrumentIds: [id] })
    expect(Number(await bankBalance())).toBe(before - 1000)
    expect(await entries(paid)).toEqual([[['103', '1000.00', '0.00'], ['102', '0.00', '1000.00']]])

    const note = await slip('issue', { ...issued, kind: 'note', instruments: [paper({ bankId: undefined, amount: '50' })] })
    const entry = await run<{ id: string; version: number }>('create-cash-entry', { type: 'in', date: '2026-06-01', cashboxId: cashbox, amount: '80' })
    await run('post-cash-entry', { id: entry.id, version: entry.version })
    const settled = await slip('collected', { direction: 'issued', kind: 'note', cashboxId: cashbox, instrumentIds: [note.instruments[0]!.id] })
    expect(await entries(settled)).toEqual([[['321', '50.00', '0.00'], ['100', '0.00', '50.00']]])
    expect((await q<{ balance: string }>('get-cashbox', { id: cashbox })).balance).toBe('30.00')
  })

  it('dövizli çek alış kurunda kalır; muhasebe fişi yerel tutarla dengelidir', async () => {
    const customer = await partner('Dövizli Müşteri', 'customer')
    for (const [date, rate] of [
      ['2026-06-10', '50'],
      ['2026-06-20', '55'],
    ])
      await harness.dispatch('base.set-currency-rate.v1', { currencyCode: 'EUR', date, type: 'buying', rate }, companyId)
    const posted = await slip('receive', { partnerId: customer, currencyCode: 'EUR', instruments: [paper({ amount: '10' })] })
    expect(await balance(customer)).toBe('-500.00')
    const [lines] = await entries(posted)
    expect(lines).toEqual([['101', '500.00', '0.00'], ['120', '0.00', '500.00']])
    // Kur değişse de karşılıksız çek cari hesapta tam olarak geri döner.
    await slip('bounced', { date: '2026-06-20', currencyCode: 'EUR', instrumentIds: [posted.instruments[0]!.id] })
    expect(await balance(customer)).toBe('0.00')
  })

  it('aynı çek ikinci kez kaydedilemez; iade edilince yeniden alınabilir (iş kuralı 10)', async () => {
    const customer = await partner('Mükerrer Müşteri', 'customer')
    const c = await cheque(customer, { serialNo: 'AB 100200' })
    expect(c.serialNo).toBe('AB100200')
    const same = { partnerId: customer, instruments: [paper({ serialNo: 'ab100200' })] }
    await expect(draft('receive', same)).rejects.toThrow()
    const returned = await slip('return', { partnerId: customer, instrumentIds: [c.id] })
    expect(await balance(customer)).toBe('0.00')
    await slip('receive', same)
    await expect(cancel(returned)).rejects.toThrow(/yeniden kaydedilmiş/)
  })

  it('bordro kuralları: durum, tarih, boş bordro ve eksik alan', async () => {
    const customer = await partner('Kural Müşteri', 'customer')
    const c = await cheque(customer)
    await expect(draft('to_portfolio', { instrumentIds: [c.id] })).rejects.toThrow(/Portföyde/)
    await expect(draft('collected', { date: '2026-06-09', bankAccountId: bank, instrumentIds: [c.id] })).rejects.toThrow(/daha eski tarihli/)
    await expect(slip('bounced')).rejects.toThrow(/yok/)
    await expect(draft('receive', { partnerId: customer, instruments: [paper({ bankId: undefined })] })).rejects.toThrow()
    const invalid = draft('receive', { partnerId: customer, instruments: [paper({ drawerTaxNo: '12345678901' })] })
    await expect(invalid).rejects.toThrow(/^(?!.*12345678901)/)
    // İki taslakta seçilen evrak yalnızca birinde işlenir.
    const [a, b] = [await draft('bounced', { instrumentIds: [c.id] }), await draft('to_guarantee', { bankAccountId: bank, instrumentIds: [c.id] })]
    await post(a)
    await expect(post(b)).rejects.toThrow(/Karşılıksız/)
    // Taslak evrak listede görünmez, taslakla silinir.
    const d = await draft('receive', { partnerId: customer, instruments: [paper({ serialNo: 'TASLAK1' })] })
    const page = () => q<{ total: number }>('page-instruments', { direction: 'received', grid: { page: 1, perPage: 50, field: 'serialNo', term: 'TASLAK1' } })
    expect((await page()).total).toBe(0)
    await run('delete-instrument-slip', { id: d.id })
    expect(rows("SELECT id FROM finance_instruments WHERE serial_no = 'TASLAK1'")).toEqual([])
  })

  it('kimlik, hesap no ve karekod şifreli saklanır; olayda yer almaz', async () => {
    const customer = await partner('Gizli Müşteri', 'customer')
    const c = await cheque(customer, { drawerTaxNo: TCKN, accountNo: '99887766', qrData: 'KAREKOD-ICERIK' })
    expect(await get(c.id)).toMatchObject({ drawerTaxNo: TCKN, drawerName: 'Gizli Müşteri' })
    const [row] = rows<Record<string, string>>(`SELECT drawer_tax_no, account_no, qr_data FROM finance_instruments WHERE id = '${c.id}'`)
    for (const value of Object.values(row!)) expect(value).toMatch(/^enc1:/)
    for (const table of ['core_outbox', 'core_audit_log']) {
      const text = JSON.stringify(rows(`SELECT * FROM ${table}`))
      for (const secret of [TCKN, '99887766', 'KAREKOD-ICERIK']) expect(text).not.toContain(secret)
    }
  })

  it('risk, karşılıksızda bloke ve vade uyarısı ayarla çalışır (iş kuralı 11)', async () => {
    const customer = await partner('Riskli Müşteri', 'customer')
    const day = (offset: number) => new Date(Date.now() + 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10)
    const c = await cheque(customer, { dueDate: day(3) })
    const exposure = () => q<{ openBalance: string; cheques: string; total: string }>('get-partner-exposure', { partnerId: customer })
    expect(await exposure()).toMatchObject({ openBalance: '-1000.00', cheques: '1000.00', total: '0.00' })
    const settings = () => q<{ version: number }>('get-settings', {})
    await run('update-settings', { version: (await settings()).version, instrumentsInRisk: false, blockOnBounce: true, instrumentOwnerUserId: adminId })
    expect((await exposure()).cheques).toBe('0.00')

    await harness.runSchedule('finance.instrument-reminders')
    await harness.drainJobs()
    expect(rows("SELECT title, body FROM core_notifications WHERE kind = 'finance.instrument-due'")).toMatchObject([
      { title: 'Vadesine 3 gün kalan çek/senet: 1 alınan', body: expect.stringContaining(c.serialNo) },
    ])

    await slip('bounced', { instrumentIds: [c.id] })
    expect(rows("SELECT title FROM core_notifications WHERE kind = 'finance.instrument-bounced'")).toEqual([{ title: 'Karşılıksız çek: Riskli Müşteri' }])
    expect(
      await harness.query('contacts.get-partner-credit.v1', { id: customer }, companyId)
    ).toMatchObject({ riskStatus: 'blocked' })
    await run('update-settings', { version: (await settings()).version, blockOnBounce: false, instrumentsInRisk: true })
  })

  it('izinler: görüntüleyen bordro açamaz', async () => {
    const user = async (email: string, permissions: string[]) => {
      const { id } = await harness.dispatch<{ id: string }>('base.create-user.v1', { name: email, email, password: 'Uzun-Parola-2026' }, companyId)
      const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: email, permissions }, companyId)
      await harness.dispatch('base.set-user-roles.v1', { userId: id, roleIds: [role.id] }, companyId)
      return id
    }
    const viewer = await user('izleyen@acme.test', ['finance.workspace.read', 'finance.instrument.read'])
    const other = await user('diger@acme.test', ['finance.workspace.read'])
    await expect(q('get-instrument-maturity', {}, viewer)).resolves.toBeDefined()
    await expect(
      run('create-instrument-slip', { direction: 'received', kind: 'cheque', type: 'bounced' }, viewer)
    ).rejects.toThrow(/finance.instrument.manage/)
    await expect(q('get-instrument-maturity', {}, other)).rejects.toThrow(/finance.instrument.read/)
  })

  it('ekranlar: bordro açma, evrak ekleme, düzenleme, seçim, kesinleştirme ve iptal', async () => {
    const customer = await partner('Ekran Müşteri', 'customer')
    const blank = await web.get('/finance/instrument-slips/new?op=received:receive')
    expect(blank.status).toBe(200)
    expect(blank.text).toMatch(/data-when-in="received:collected,issued:collected"\s+hidden disabled/)
    const created = await web.post('/finance/instrument-slips', { op: 'received:receive', kind: 'cheque', partnerId: customer, date: '2026-06-10', currencyCode: 'TRY' })
    expect(created.status).toBe(303)
    const url = created.headers.get('location')!.split('?')[0]!
    const version = async () => /name="version" value="(\d+)"/.exec((await web.get(url)).text)![1]!
    const bad = await web.post(`${url}/lines`, { version: await version(), serialNo: 'EKRAN1', dueDate: DUE, amount: '250,50' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('EKRAN1')
    const line = { serialNo: 'EKRAN1', dueDate: DUE, amount: '250,50', bankId }
    expect((await web.post(`${url}/lines`, { version: await version(), ...line })).status).toBe(303)
    const lineId = /\?line=([^#"]+)/.exec((await web.get(url)).text)![1]!
    expect((await web.get(`${url}?line=${lineId}`)).text).toContain('Evrakı düzenle')
    expect((await web.post(`${url}/lines`, { version: await version(), ...line, instrumentId: lineId, amount: '300' })).status).toBe(303)
    expect((await web.post(`${url}/actions/post`, { version: await version() })).status).toBe(303)

    const card = await web.get(`/finance/instruments/${lineId}`)
    expect(card.text).toContain('Tahsile ver')
    const next = await web.post('/finance/instrument-slips', { op: 'received:to_collection', kind: 'cheque', bank: `bank:${bank}`, date: '2026-06-11', [`pick_${lineId}`]: '1' })
    const nextUrl = next.headers.get('location')!.split('?')[0]!
    const chooser = await web.get(nextUrl)
    expect(chooser.text).toMatch(new RegExp(`name="pick_${lineId}"[^>]*checked`))
    const v = () => web.get(nextUrl).then((r) => /name="version" value="(\d+)"/.exec(r.text)![1]!)
    expect((await web.post(`${nextUrl}/instruments`, { version: await v(), [`pick_${lineId}`]: '1' })).status).toBe(303)
    expect((await web.post(`${nextUrl}/actions/post`, { version: await v() })).status).toBe(303)
    expect((await web.post(`${nextUrl}/actions/cancel`, { version: await v(), reason: 'Deneme' })).status).toBe(303)

    for (const path of [
      '/finance/workspace',
      '/finance/instruments',
      '/finance/instruments?state=portfolio',
      '/finance/instruments?overdue=1',
      '/finance/issued-instruments',
      '/finance/instrument-slips',
      '/finance/instrument-slips?direction=issued',
      `/finance/instrument-slips/new?op=received:endorse&instrument=${lineId}`,
      '/finance/reports/instruments',
      '/finance/settings',
      `/finance/partners/${customer}`,
      '/accounting/mapping-rules',
    ]) {
      const page = await web.get(path)
      expect([path, page.status]).toEqual([path, 200])
    }
    const csv = await web.get('/finance/instruments/export')
    expect(csv.text).toContain('EKRAN1')
    expect(csv.text).not.toContain(TCKN)
  })
})
