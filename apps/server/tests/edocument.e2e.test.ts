/**
 * edocument modülü, birinci dilim (Modül Kitapçığı edocument, "Kabul kriterleri" 1–5): belge türü seçimi,
 * numaralandırma, UBL-TR, gönderim kuyruğu, durum izleme, iptal ve ekranlar. Gönderim test entegratörüyledir.
 */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localDate } from '@atlas/sdk'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Invoice {
  id: string
  number: string
  status: string
  version: number
}
interface Doc {
  id: string
  version: number
  kind: string
  profile: string
  invoiceType: string
  documentNo: string
  uuid: string
  receiverVkn: string
  status: string
  statusDetail: string
  retryCount: number
  total: string
  hasXml: boolean
  history: Array<{ status: string; message: string; code: string }>
}

interface Worklist {
  items: Array<{ work: string; id: string; documentNo: string }>
  counts: Record<string, number>
  drafts: number | null
}

describe('e-Belge · giden faturalar', () => {
  let harness: HttpHarness
  let companyId: string
  let taxOfficeId: string
  let districtId: string
  let adminId: string
  let vat20: string
  let web: CookieClient
  let serial = 0
  const today = localDate(new Date())

  const call = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const ask = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const run = <T>(name: string, input: unknown, as?: string) => call<T>(`edocument.${name}.v1`, input, as)
  const q = <T>(name: string, input: unknown, as?: string) => ask<T>(`edocument.${name}.v1`, input, as)

  const vkn = () => {
    const d = String(400000000 + ++serial * 137)
    let sum = 0
    for (let i = 0; i < 9; i++) {
      const t = (Number(d[i]) + 9 - i) % 10
      sum += t === 0 ? 0 : (t * 2 ** (9 - i)) % 9 || 9
    }
    return `${d}${(10 - (sum % 10)) % 10}`
  }
  const tckn = () => {
    const d = [...String(200000000 + ++serial * 137)].map(Number)
    const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!
    const even = d[1]! + d[3]! + d[5]! + d[7]!
    const ten = (((odd * 7 - even) % 10) + 10) % 10
    return `${d.join('')}${ten}${(odd + even + ten) % 10}`
  }
  /** Outbox olaylarını ve arka plan işlerini bitirir. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
      expect(await harness.drainJobs()).toMatchObject({ retried: 0, dead: 0 })
    }
  }
  const partner = async (
    name: string,
    over: Record<string, unknown> = {},
    address: Record<string, unknown> | null = {}
  ): Promise<string> => {
    const { id } = await call<{ id: string }>('contacts.create-partner.v1', {
      kind: 'company',
      name,
      countryCode: 'TR',
      roles: ['customer'],
      ...(over.kind === 'person' || over.countryCode ? {} : { taxNumber: vkn(), taxOfficeId }),
      ...over,
    })
    if (address)
      await call('contacts.save-partner-address.v1', {
        partnerId: id,
        type: 'invoice',
        line1: 'Atatürk Cad. No 5',
        cityCode: 'TR-34',
        districtId,
        countryCode: 'TR',
        ...address,
      })
    await settle()
    return id
  }
  const draft = (partnerId: string, line: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
    call<Invoice>('finance.create-invoice.v1', {
      partnerId,
      invoiceDate: '2026-06-10',
      lines: [{ description: 'Danışmanlık', qty: '1', unitPrice: '1000', taxIds: [vat20], ...line }],
      ...over,
    })
  const post = (d: Invoice, as?: string) => call<Invoice>('finance.post-invoice.v1', { id: d.id, version: d.version }, as)
  const docOf = async (invoiceId: string): Promise<Doc> => {
    const d = await q<Doc | null>('get-document-status-by-source', { module: 'finance', type: 'invoice', id: invoiceId })
    return q<Doc>('get-document', { id: d!.id })
  }
  const xmlOf = async (d: Doc) => (await q<{ xml: string }>('get-document-xml', { id: d.id })).xml
  const settings = async (patch: Record<string, unknown>) => {
    const s = await q<{ version: number }>('get-settings', {})
    return run('update-settings', { ...patch, version: s.version })
  }
  const notifications = () => {
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      return db.prepare("SELECT user_id, kind, title, body FROM core_notifications WHERE kind LIKE 'edocument.%'").all() as Array<{
        user_id: string
        kind: string
        title: string
        body: string
      }>
    } finally {
      db.close()
    }
  }

  let bora: string
  let ayseTckn: string
  let ayse: string

  beforeAll(async () => {
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'product', 'finance', 'edocument', 'demointegrator'],
      // İşler testte elle çalıştırılır; kuyruktaki belge böylece gözlenebilir.
      env: {
        ATLAS_EMBEDDED_WORKER: 'false',
        ATLAS_MAIL_TRANSPORT: 'log',
        // Ayrı entegratör modülü ve şifre kasasının anahtarı
        ATLAS_ADDONS_PATH: 'addons,apps/server/tests/fixtures/addons',
        ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}`,
      },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    adminId = (await ask<Array<{ id: string; email: string }>>('base.list-users.v1', {})).find((u) => u.email === ADMIN.email)!.id
    taxOfficeId = (await ask<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id
    districtId = (await ask<Array<{ id: string; name: string }>>('base.list-districts.v1', { cityCode: 'TR-34' }))[0]!.id
    vat20 = (await ask<Array<{ id: string; type: string; isActive: boolean; rateText: string }>>('base.list-taxes.v1', {})).find(
      (t) => t.type === 'vat' && t.isActive && t.rateText === '%20'
    )!.id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
  }, 120_000)
  afterAll(() => harness.close())

  it('e-Belge kapalıyken fatura finans serisinden numara alır; eksik şirket kartıyla açılmaz', async () => {
    const id = await partner('Bora Ticaret A.Ş.')
    const posted = await post(await draft(id))
    expect(posted.number).not.toMatch(/^[A-Z0-9]{3}2026\d{9}$/)
    await settle()
    expect(await q('get-document-status-by-source', { module: 'finance', type: 'invoice', id: posted.id })).toBeNull()

    const open = { efaturaSince: '2025-01-01', earsivSince: '2025-01-01', senderCity: 'İstanbul', senderDistrict: 'Kadıköy' }
    await expect(settings(open)).rejects.toThrow('VKN (10 hane)')
    const c = await ask<{ id: string; version: number }>('base.get-company.v1', {})
    await call('base.update-company.v1', {
      id: c.id,
      version: c.version,
      code: 'ACME',
      legalName: 'Acme Ticaret A.Ş.',
      taxNumber: vkn(),
      taxOffice: 'Kadıköy',
      address: 'Bağdat Cad. No 1',
    })
    await settings(open)
    // Açılışta mevcut carilerin mükellef durumu öğrenilir.
    await settle()
    expect(await q<unknown[]>('list-taxpayers', {})).toHaveLength(1)
  })

  it('seri tanımlanmadan fatura kesinleşmez; taslak olduğu gibi kalır', async () => {
    bora = await partner('Bora Bilişim A.Ş.')
    const d = await draft(bora)
    await expect(post(d)).rejects.toThrow('e-Fatura serisi tanımlı değil')
    expect((await ask<Invoice>('finance.get-invoice.v1', { id: d.id })).status).toBe('draft')
    await run('create-series', { kind: 'efatura', prefix: 'ABC', year: 2026 })
    await run('create-series', { kind: 'earsiv', prefix: 'ARS', year: 2026 })
    await expect(run('create-series', { kind: 'earsiv', prefix: 'ABC' })).rejects.toThrow('Geçersiz girdi')
  })

  it('e-Fatura kullanıcısına e-Fatura, diğerine e-Arşiv kuyruğa girer (kabul 1)', async () => {
    ayseTckn = tckn()
    ayse = await partner('Ayşe Nur Yılmaz', { kind: 'person', nationalId: ayseTckn })
    const first = await post(await draft(bora))
    expect(first.number).toBe('ABC2026000000001')
    const second = await post(await draft(ayse))
    expect(second.number).toBe('ARS2026000000001')
    await harness.drainOutbox()
    expect(await docOf(first.id)).toMatchObject({
      kind: 'efatura',
      profile: 'TEMELFATURA',
      invoiceType: 'SATIS',
      status: 'queued',
      total: '1200.00',
      hasXml: true,
    })
    expect(await docOf(second.id)).toMatchObject({ kind: 'earsiv', profile: 'EARSIVFATURA', status: 'queued', hasXml: true })
    const uuid = (await docOf(first.id)).uuid

    await settle()
    const sent = await docOf(first.id)
    expect(sent).toMatchObject({ status: 'sent', uuid })
    expect((await docOf(second.id)).status).toBe('sent')
    // Durum, periyodik işle sorulur.
    await harness.runSchedule('edocument.poll-documents')
    await settle()
    expect((await docOf(first.id)).status).toBe('delivered')
    expect((await docOf(second.id)).status).toBe('delivered')
    expect((await xmlOf(await docOf(second.id)))).toContain('<cbc:FamilyName>Yılmaz</cbc:FamilyName>')
  })

  it('yıl değişince sıra 1’den başlar; seri yılı fatura tarihinin yılıdır (kabul 3)', async () => {
    expect((await post(await draft(bora, {}, { invoiceDate: '2025-12-30' }))).number).toBe('ABC2025000000001')
    expect((await post(await draft(bora))).number).toBe('ABC2026000000002')
    expect((await post(await draft(bora, {}, { invoiceDate: '2025-12-31' }))).number).toBe('ABC2025000000002')
    await settle()
  })

  it('tevkifatlı satış TEVKIFAT tipinde, kodu ve tutarıyla UBL’ye çevrilir (kabul 2)', async () => {
    const posted = await post(await draft(bora, { withholdingCode: '606', unitPrice: '10000' }))
    await settle()
    const d = await docOf(posted.id)
    // Şemaya uymayan belge gönderilmez; `sent` şema doğrulamasının geçtiğini gösterir.
    expect(d).toMatchObject({ invoiceType: 'TEVKIFAT', status: 'sent', total: '10200.00' })
    const xml = (await xmlOf(d)).replace(/\s*\n\s*/g, '')
    expect(xml).toContain('<cbc:InvoiceTypeCode>TEVKIFAT</cbc:InvoiceTypeCode>')
    expect(xml).toContain(
      '<cac:WithholdingTaxTotal><cbc:TaxAmount currencyID="TRY">1800.00</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="TRY">2000.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="TRY">1800.00</cbc:TaxAmount><cbc:CalculationSequenceNumeric>1</cbc:CalculationSequenceNumeric><cbc:Percent>90</cbc:Percent>'
    )
    expect(xml).toContain('<cbc:TaxTypeCode>606</cbc:TaxTypeCode>')
  })

  it('fatura kesinleşmeden önce eksikler panelde görünür ve kesinleştirme durur', async () => {
    const id = await partner('Adressiz Ltd.', {}, { districtId: undefined })
    const d = await draft(id)
    const page = await web.get(`/finance/invoices/${d.id}`)
    expect(page.text).toContain('Alıcı: adreste ilçe gerekli.')
    await expect(post(d)).rejects.toThrow('adreste ilçe gerekli')

    const ready = await web.get(`/finance/invoices/${(await draft(bora)).id}`)
    expect(ready.text).toContain('Kesinleşince e-Fatura oluşur: Temel fatura, Satış.')
    const mixed = await draft(bora, {}, {
      lines: [
        { description: 'A', qty: '1', unitPrice: '100', taxIds: [vat20], withholdingCode: '606' },
        { description: 'B', qty: '1', unitPrice: '100', taxIds: [vat20], exemptionCode: '302' },
      ],
    })
    await expect(post(mixed)).rejects.toThrow('aynı e-belgede olamaz')
  })

  it('mal ihracatı e-belgeye çevrilmez; finans serisinden numara alır ve gerekçesi görünür', async () => {
    const d = await draft(bora, { exemptionCode: '301' })
    expect((await web.get(`/finance/invoices/${d.id}`)).text).toContain('GİB portalından düzenleyin')
    expect((await post(d)).number).not.toMatch(/^ABC/)
    await settle()
  })

  it('e-belgeye çevrilmeyecek işaretli fatura atlanır', async () => {
    const d = await draft(bora)
    const db = new Database(harness.dbFile)
    db.prepare("UPDATE finance_invoices SET edocument_policy = 'skip' WHERE id = ?").run(d.id)
    db.close()
    expect((await post(d)).number).not.toMatch(/^ABC/)
    await settle()
  })

  it('alış iadesi, satıcının belge numarasıyla IADE tipinde temel e-Fatura olur', async () => {
    const supplier = await partner('Tedarik A.Ş.', { roles: ['supplier'] })
    const bill = async (supplierInvoiceNo: string) => {
      const b = await call<Invoice>('finance.create-vendor-bill.v1', {
        partnerId: supplier,
        invoiceDate: '2026-05-01',
        supplierInvoiceNo,
        lines: [{ description: 'Mal', qty: '10', unitPrice: '50', taxIds: [vat20] }],
      })
      const posted = await call<Invoice>('finance.post-vendor-bill.v1', { id: b.id, version: b.version })
      const r = await call<Invoice>('finance.create-vendor-return-invoice.v1', { invoiceId: posted.id, invoiceDate: '2026-05-20' })
      return call<Invoice>('finance.post-vendor-bill.v1', { id: r.id, version: r.version })
    }
    const returned = await bill('TDR2026000000042')
    expect(returned.number).toMatch(/^ABC2026/)
    await settle()
    const d = await docOf(returned.id)
    expect(d).toMatchObject({ invoiceType: 'IADE', profile: 'TEMELFATURA', status: 'sent' })
    const xml = (await xmlOf(d)).replace(/\s*\n\s*/g, '')
    expect(xml).toContain('<cbc:ID>TDR2026000000042</cbc:ID><cbc:IssueDate>2026-05-01</cbc:IssueDate><cbc:DocumentTypeCode>IADE')
    // Kâğıt alış faturasının iadesi e-belge olamaz.
    expect((await bill('A-1')).number).not.toMatch(/^ABC/)
    await settle()
  })

  it('geçici hatada yeniden denenir; 10 denemeden sonra gönderilemedi olur ve bildirim gider (kabul 4)', async () => {
    const posted = await post(await draft(bora, {}, { notes: '[test:gecici-hata]' }), adminId)
    await harness.drainOutbox()
    await harness.drainJobs()
    expect(await docOf(posted.id)).toMatchObject({ status: 'queued', retryCount: 1, statusDetail: 'Test entegratörü yanıt vermiyor.' })
    // Bekleme süresi dolmadan yeniden denenmez.
    await harness.drainJobs()
    expect((await docOf(posted.id)).retryCount).toBe(1)
    for (let i = 2; i < 10; i++) await harness.drainJobs(true)
    expect(await docOf(posted.id)).toMatchObject({ status: 'queued', retryCount: 9 })
    expect(notifications()).toEqual([])
    await harness.drainJobs(true)
    const failed = await docOf(posted.id)
    expect(failed).toMatchObject({ status: 'failed', retryCount: 10, documentNo: posted.number })
    expect(notifications()).toEqual([
      expect.objectContaining({ user_id: adminId, kind: 'edocument.document-failed', title: `${posted.number} gönderilemedi` }),
    ])

    // Yeniden gönderilen belge numarasını ve ETTN'sini korur.
    await run('resend-document', { id: failed.id, version: failed.version })
    expect(await docOf(posted.id)).toMatchObject({ status: 'queued', retryCount: 0, uuid: failed.uuid, documentNo: posted.number })
    await expect(run('resend-document', { id: failed.id, version: failed.version })).rejects.toThrow('sayfayı yenileyin')
    await harness.drainJobs()
    // Gönderilmemiş belge fatura iptalini engellemez; belge de kapanır.
    const inv = await ask<Invoice>('finance.get-invoice.v1', { id: posted.id })
    await call('finance.cancel-invoice.v1', { id: inv.id, version: inv.version, reason: 'Hatalı' })
    await harness.drainOutbox()
    await harness.drainJobs(true)
    expect((await docOf(posted.id)).status).toBe('cancelled')
  })

  it('entegratörün geri çevirdiği belge hatalı kalır, kendiliğinden yeniden denenmez', async () => {
    const posted = await post(await draft(bora, {}, { notes: '[test:kalici-hata]' }), adminId)
    await settle()
    const d = await docOf(posted.id)
    expect(d).toMatchObject({ status: 'error', retryCount: 0 })
    expect(d.history[0]).toMatchObject({ status: 'error', code: 'TEST-1150' })
    expect((await harness.drainJobs(true)).claimed).toBe(0)
    const page = await web.get(`/edocument/${d.kind}/${d.id}`)
    expect(page.text).toContain('Yeniden gönder')
    expect((await web.get('/edocument/efatura?view=problem')).text).toContain(posted.number)
    expect((await web.post(`/edocument/${d.kind}/${d.id}/actions/resend`, { version: String(d.version) })).status).toBe(303)
    await settle()
    expect((await docOf(posted.id)).status).toBe('error')
  })

  it('gönderilmiş e-Fatura finansta iptal edilemez, iade önerilir; portal iptali bildirilince edilir (kabul 5)', async () => {
    const posted = await post(await draft(bora))
    await settle()
    const cancel = async () => {
      const inv = await ask<Invoice>('finance.get-invoice.v1', { id: posted.id })
      return call<Invoice>('finance.cancel-invoice.v1', { id: inv.id, version: inv.version, reason: 'Yanlış alıcı' })
    }
    await expect(cancel()).rejects.toThrow('iade faturası düzenleyin')
    const d = await docOf(posted.id)
    await expect(run('confirm-portal-cancellation', { id: d.id, version: d.version, reason: '' })).rejects.toThrow('Geçersiz girdi')
    await run('confirm-portal-cancellation', { id: d.id, version: d.version, reason: 'Alıcı onayladı' })
    expect((await cancel()).status).toBe('cancelled')
    await settle()
    expect((await docOf(posted.id)).status).toBe('cancelled')
  })

  it('e-Arşiv iptal süresi içindeyse iptal edilir ve entegratöre iletilir; süresi dolduysa edilmez', async () => {
    const cancel = async (id: string) => {
      const inv = await ask<Invoice>('finance.get-invoice.v1', { id })
      return call('finance.cancel-invoice.v1', { id, version: inv.version, reason: 'Vazgeçildi' })
    }
    const fresh = await post(await draft(ayse, {}, { invoiceDate: today }))
    const old = await post(await draft(ayse))
    await settle()
    await expect(cancel(old.id)).rejects.toThrow('8 günlük iptal süresi doldu')
    await cancel(fresh.id)
    await harness.drainOutbox()
    expect((await docOf(fresh.id)).status).toBe('cancel_requested')
    await settle()
    expect((await docOf(fresh.id)).status).toBe('cancelled')
  })

  it('ticari faturanın reddi bildirilir; fatura kendiliğinden iptal olmaz', async () => {
    const taxNumber = (await ask<{ taxNumber: string }>('contacts.get-partner.v1', { id: bora })).taxNumber
    await run('set-taxpayer-profile', { vkn: taxNumber, profile: 'TICARIFATURA' })
    const posted = await post(await draft(bora, {}, { notes: '[test:red]' }), adminId)
    const accepted = await post(await draft(bora))
    await settle()
    await harness.runSchedule('edocument.poll-documents')
    await settle()
    expect(await docOf(posted.id)).toMatchObject({ profile: 'TICARIFATURA', status: 'rejected' })
    expect((await docOf(accepted.id)).status).toBe('accepted')
    expect((await ask<Invoice>('finance.get-invoice.v1', { id: posted.id })).status).toBe('posted')
    expect(notifications().filter((n) => n.kind === 'edocument.document-rejected')).toEqual([
      expect.objectContaining({ user_id: adminId, title: expect.stringContaining(posted.number) }),
    ])
    await run('set-taxpayer-profile', { vkn: taxNumber, profile: '' })
  })

  it('reddedilen fatura karar bekler: finansta doğrudan iptal edilir ya da gerekçeyle kapatılır', async () => {
    const taxNumber = (await ask<{ taxNumber: string }>('contacts.get-partner.v1', { id: bora })).taxNumber
    await run('set-taxpayer-profile', { vkn: taxNumber, profile: 'TICARIFATURA' })
    const [cancelled, kept] = [await post(await draft(bora, {}, { notes: '[test:red]' })), await post(await draft(bora, {}, { notes: '[test:red]' }))]
    await settle()
    await harness.runSchedule('edocument.poll-documents')
    await settle()
    const decisions = async () => (await q<Worklist>('get-worklist', {})).items.filter((i) => i.work === 'decide').map((i) => i.documentNo)
    expect(await decisions()).toEqual(expect.arrayContaining([cancelled.number, kept.number]))
    expect((await web.get('/edocument/efatura?view=undecided')).text).toContain(kept.number)
    const page = (await web.get(`/edocument/efatura/${(await docOf(cancelled.id)).id}`)).text
    expect(page).toContain(`/finance/invoices/${cancelled.id}#cancel`)
    // Ret, faturayı GİB'de iptal eder; portal bildirimi istenmez.
    expect(page).not.toContain('Portal iptalini bildir')
    expect((await web.get(`/finance/invoices/${cancelled.id}`)).text).toContain('id="cancel"')

    const { version } = await ask<Invoice>('finance.get-invoice.v1', { id: cancelled.id })
    expect((await call<Invoice>('finance.cancel-invoice.v1', { id: cancelled.id, version, reason: 'Alıcı reddetti' })).status).toBe('cancelled')
    await settle()
    expect((await docOf(cancelled.id)).status).toBe('cancelled')

    const d = await docOf(kept.id)
    const settleUrl = `/edocument/efatura/${d.id}/actions/settle`
    expect((await web.post(settleUrl, { version: String(d.version), note: '' })).status).toBe(422)
    expect((await web.post(settleUrl, { version: String(d.version), note: 'Alıcı yazılı kabul etti' })).status).toBe(303)
    expect(await docOf(kept.id)).toMatchObject({ status: 'rejected', resolutionNote: 'Alıcı yazılı kabul etti' })
    expect((await ask<Invoice>('finance.get-invoice.v1', { id: kept.id })).status).toBe('posted')
    const left = await decisions()
    expect(left).not.toContain(cancelled.number)
    expect(left).not.toContain(kept.number)
    expect((await web.post(settleUrl, { version: String((await docOf(kept.id)).version), note: 'Tekrar' })).status).toBe(422)
    await run('set-taxpayer-profile', { vkn: taxNumber, profile: '' })
  })

  it('hatalı belge eksiğin düzeltileceği yeri gösterir; eksik kalmayınca yeniden gönderilir', async () => {
    const posted = await post(await draft(bora, {}, { notes: '[test:kalici-hata]' }))
    await settle()
    const d = await docOf(posted.id)
    const url = `/edocument/efatura/${d.id}`
    expect((await web.get(url)).text).toContain('Kayıtlarda eksik görünmüyor')
    const c = await ask<{ id: string; version: number }>('base.get-company.v1', {})
    const save = async (address: string) => {
      const { version } = await ask<{ version: number }>('base.get-company.v1', {})
      await call('base.update-company.v1', { id: c.id, version, code: 'ACME', legalName: 'Acme Ticaret A.Ş.', taxNumber: '9876543217', taxOffice: 'Kadıköy', address })
    }
    await save('')
    expect(await q('get-document', { id: d.id })).toMatchObject({ fixes: [{ area: 'company' }] })
    expect((await web.get(url)).text).toContain(`/base/companies/${c.id}`)
    expect((await q<Worklist>('get-worklist', {})).items).toContainEqual(expect.objectContaining({ work: 'fix', id: d.id }))
    await save('Bağdat Cad. No 1')
    expect(await q('get-document', { id: d.id })).toMatchObject({ fixes: [] })
  })

  it('gönderilen belge alıcıya e-postayla iletilir; gönderilmemiş belge iletilmez', async () => {
    const posted = await post(await draft(ayse))
    await settle()
    const d = await docOf(posted.id)
    const url = `/edocument/earsiv/${d.id}/actions/email`
    expect((await web.get(`/edocument/earsiv/${d.id}`)).text).toContain('E-posta ile gönder')
    const mail = { version: String(d.version), subject: 'Faturanız', body: 'Ektedir.' }
    expect((await web.post(url, { ...mail, recipient: 'adres-degil' })).status).toBe(422)
    expect((await web.post(url, { ...mail, recipient: 'ayse@example.test' })).status).toBe(303)
    await settle()
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      expect(db.prepare('SELECT count(*) AS n FROM core_messages WHERE resource_id = ?').get(d.id)).toEqual({ n: 1 })
    } finally {
      db.close()
    }
    expect((await docOf(posted.id)) as unknown as { emailedAt: string }).toMatchObject({ emailedAt: expect.stringMatching(/^20/) })
    const failed = (await q<Doc[]>('list-documents', { status: 'error' }))[0]!
    expect(await q('get-document-email', { id: failed.id })).toBeNull()
    await expect(run('email-document', { id: failed.id, version: failed.version, recipient: 'a@example.test', subject: 'x', body: 'y' })).rejects.toThrow('entegratöre iletilmiş')
  })

  it('kesinleşecek faturalar, dönem kontrolü ve kurulum rehberi eksikleri gösterir', async () => {
    const blocked = await draft(await partner('Eksik Adres Ltd.', {}, null), {}, { invoiceDate: '2026-07-05' })
    const { rows } = await q<{ rows: Array<{ id: string; plan: { outcome: string } }> }>('list-pending-invoices', {})
    expect(rows.find((r) => r.id === blocked.id)).toMatchObject({ plan: { outcome: 'blocked' } })
    const pending = (await web.get('/edocument/pending?view=blocked')).text
    expect(pending).toContain('Eksik Adres Ltd.')
    expect(pending).toContain('Alıcı: adres gerekli.')
    expect((await web.get('/edocument/pending?view=ready')).text).not.toContain('Eksik Adres Ltd.')

    await expect(q('get-period-check', { month: '2026-13' })).rejects.toThrow('Geçersiz girdi')
    const invoice = await post(await draft(ayse, {}, { invoiceDate: '2026-07-06' }))
    await settle()
    const july = await q<{ outgoing: Array<{ kind: string; done: number; amounts: unknown[] }>; drafts: number; undocumented: unknown[] }>('get-period-check', { month: '2026-07' })
    expect(july).toMatchObject({ drafts: 1, undocumented: [] })
    expect(july.outgoing.find((o) => o.kind === 'earsiv')).toMatchObject({ done: 1, amounts: [{ currencyCode: 'TRY', amount: '1200.00' }] })
    expect((await q<{ undocumented: Array<{ number: string }> }>('get-period-check', { month: '2026-06' })).undocumented.length).toBeGreaterThan(0)
    expect((await web.get('/edocument/period?month=2026-07')).text).toContain('Temmuz 2026')
    expect((await web.get('/edocument/period?month=bozuk')).status).toBe(200)
    expect(invoice.status).toBe('posted')

    const setup = await q<{ started: boolean; steps: Array<{ key: string; done: boolean }> }>('get-setup-status', {})
    expect(setup.started).toBe(true)
    // Deneme entegratörüyle kurulum tamam sayılmaz.
    expect(Object.fromEntries(setup.steps.map((s) => [s.key, s.done]))).toMatchObject({ company: true, start: true, provider: false })
    expect((await web.get('/edocument/setup')).text).toContain('Entegratörü ayarla')
  })

  it('sorgulanmamış alıcıya fatura kesinleşmez; sorgu bitince kesinleşir', async () => {
    const { id } = await call<{ id: string }>('contacts.create-partner.v1', {
      kind: 'company',
      name: 'Yeni Müşteri A.Ş.',
      countryCode: 'TR',
      taxNumber: vkn(),
      taxOfficeId,
      roles: ['customer'],
    })
    await call('contacts.save-partner-address.v1', {
      partnerId: id,
      type: 'invoice',
      line1: 'Cadde 1',
      cityCode: 'TR-34',
      districtId,
      countryCode: 'TR',
    })
    const d = await draft(id)
    await expect(post(d)).rejects.toThrow('henüz sorgulanmadı')
    expect((await web.get(`/finance/invoices/${d.id}`)).text).toContain(`/edocument/taxpayers?partner=${id}`)
    await settle()
    expect((await post(d)).number).toMatch(/^ABC2026/)
    await settle()
  })

  it('eski mükellef bilgisi göndermeden önce yeniden sorulur; tür değiştiyse belge gönderilmez', async () => {
    const id = await partner('Eski Bilgi A.Ş.')
    const taxNumber = (await ask<{ taxNumber: string }>('contacts.get-partner.v1', { id })).taxNumber
    const db = new Database(harness.dbFile)
    db.prepare("UPDATE edocument_taxpayers SET is_efatura = 0, checked_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").run((await q<{ id: string }>('get-taxpayer', { vkn: taxNumber })).id)
    db.close()
    const posted = await post(await draft(id))
    expect(posted.number).toMatch(/^ARS/)
    await settle()
    const d = await docOf(posted.id)
    expect(d.status).toBe('error')
    expect(d.statusDetail).toContain('Alıcı artık e-Fatura kullanıcısı')
    expect(await q('is-einvoice-user', { vkn: taxNumber })).toBe(true)
  })

  it('elle gönderimde belge kuyrukta bekler; yurt dışı alıcıya e-Arşiv kesilir', async () => {
    await settings({ autoSend: false })
    const nord = await partner(
      'Nordwind GmbH',
      { countryCode: 'DE', foreignTaxId: 'DE100000001' },
      { line1: 'Hauptstraße 1', cityCode: undefined, districtId: undefined, countryCode: 'DE' }
    )
    const posted = await post(await draft(nord, { exemptionCode: '302' }))
    await settle()
    const d = await docOf(posted.id)
    expect(d).toMatchObject({ kind: 'earsiv', status: 'queued', invoiceType: 'ISTISNA', receiverVkn: '2222222222' })
    const page = await web.get(`/edocument/${d.kind}/${d.id}`)
    expect(page.status).toBe(200)
    expect((await web.post(`/edocument/${d.kind}/${d.id}/actions/send`, { version: String(d.version) })).status).toBe(303)
    await settle()
    expect((await docOf(posted.id)).status).toBe('sent')
    await settings({ autoSend: true })
  })

  it('ekranlar: çalışma alanı, listeler, belge kaydı, XML, mükellef, seriler, ayarlar ve entegratör', async () => {
    for (const path of ['workspace', 'efatura', 'earsiv', 'taxpayers', 'settings', 'series', 'provider'])
      expect((await web.get(`/edocument/${path}`)).status, path).toBe(200)
    const list = await q<Doc[]>('list-documents', { kind: 'efatura' })
    const d = list.find((x) => x.status === 'sent' || x.status === 'delivered')!
    const page = await web.get(`/edocument/${d.kind}/${d.id}`)
    expect(page.text).toContain(d.uuid)
    expect(page.text).toContain('Portal iptalini bildir')
    const file = await web.get(`/edocument/${d.kind}/${d.id}/xml`)
    expect(file.headers.get('content-disposition')).toContain(`${d.documentNo}.xml`)
    expect(file.text).toContain(`<cbc:UUID>${d.uuid}</cbc:UUID>`)

    expect((await web.post('/edocument/taxpayers', { vkn: '12' })).status).toBe(422)
    expect((await web.post('/edocument/taxpayers', { vkn: vkn() })).status).toBe(303)
    expect((await web.post('/edocument/series', { kind: 'efatura', prefix: 'xyz', year: '2026', nextNo: '15' })).status).toBe(303)
    expect((await web.get('/edocument/series')).text).toContain('XYZ2026000000015')
    const s = await q<Array<{ id: string; prefix: string; year: number }>>('list-series', {})
    const used = s.find((x) => x.prefix === 'ABC' && x.year === 2026)!
    expect((await web.post(`/edocument/series/${used.id}/delete`)).status).toBe(422)
    expect((await web.post(`/edocument/series/${s.find((x) => x.prefix === 'XYZ')!.id}/delete`)).status).toBe(303)
    const live = await web.post('/edocument/provider', { providerCode: 'test', environment: 'live', senderAlias: '', version: '0' })
    expect(live.status).toBe(422)
    await settle()
  })

  it('izinler: yalnızca okuyabilen kullanıcı yeniden gönderemez ve ayarı göremez', async () => {
    const role = await call<{ id: string }>('base.create-role.v1', {
      name: 'e-Belge okur',
      permissions: ['edocument.workspace.read', 'edocument.document.read'],
    })
    const user = await call<{ id: string }>('base.create-user.v1', {
      name: 'Okur',
      email: 'okur@acme.test',
      password: 'Belge-Okuma-Parolasi-1',
    })
    await call('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] })
    const d = (await q<Doc[]>('list-documents', { status: 'error' }))[0]!
    await expect(run('resend-document', { id: d.id, version: d.version }, user.id)).rejects.toThrow()
    await expect(q('get-settings', {}, user.id)).rejects.toThrow()
    expect(await q<Doc[]>('list-documents', {}, user.id)).not.toHaveLength(0)
    // Göremediği gelen belge ve finans faturası çalışma alanında sayılmaz.
    expect(await q<Worklist>('get-worklist', {}, user.id)).toMatchObject({ drafts: null, counts: { answer: 0, convert: 0 } })
    expect(await q('list-pending-invoices', {}, user.id)).toEqual({ rows: [], total: 0 })
    const reader = harness.client()
    await reader.login('okur@acme.test', 'Belge-Okuma-Parolasi-1')
    expect((await reader.get('/edocument/workspace')).status).toBe(200)
    expect((await reader.get('/edocument/period')).status).toBe(200)
    expect((await reader.get('/edocument/setup')).status).toBe(403)
  })

  describe('entegratör ayrı modülden gelir ve ekrandan değiştirilir', () => {
    interface Connection {
      providerCode: string
      environment: string
      isActive: boolean
      version: number
      fields: Array<{ key: string; value: string; isSet: boolean }>
      test: { status: string; message: string }
    }
    const connection = async (providerCode: string, environment: string) =>
      (await q<{ connections: Connection[] }>('get-provider-settings', {})).connections.find(
        (c) => c.providerCode === providerCode && c.environment === environment
      )!
    const demo = { providerCode: 'demo', environment: 'live' }
    const form = { ...demo, senderAlias: 'urn:mail:defaultgb@acme.test', 'settings.package': 'b' }
    const row = () => {
      const db = new Database(harness.dbFile, { readonly: true })
      try {
        return {
          provider: db.prepare("SELECT * FROM edocument_providers WHERE provider_code = 'demo'").get() as Record<string, unknown>,
          dump: JSON.stringify([
            db.prepare('SELECT * FROM edocument_providers').all(),
            db.prepare('SELECT * FROM core_secrets').all(),
            db.prepare("SELECT * FROM core_audit_log WHERE resource_type IN ('edocument.provider', 'core.secret')").all(),
          ]),
        }
      } finally {
        db.close()
      }
    }

    it('alanları entegratör belirler; eksik ve hatalı değer kaydedilmez', async () => {
      const page = await web.get('/edocument/provider?provider=demo&environment=live')
      expect(page.text).toContain('name="settings.service-url"')
      expect(page.text).toContain('value="https://demo.invalid"')
      expect((await connection('demo', 'test')).fields[0]!.value).toBe('https://test.demo.invalid')
      const bad = await web.post('/edocument/provider', {
        ...form,
        'settings.service-url': 'http://demo.invalid',
        'settings.username': 'acme',
        'settings.password': '',
        version: '0',
      })
      expect(bad.status).toBe(422)
      expect(bad.text).toContain('https:// ile başlamalı')
      expect(bad.text).toContain('zorunlu')
      expect((await connection('demo', 'live')).version).toBe(0)
    })

    it('şifre kasada durur; dökümde, denetim kaydında ve ekranda görünmez (kabul 7)', async () => {
      const saved = await web.post('/edocument/provider', {
        ...form,
        'settings.service-url': 'https://demo.invalid/v2',
        'settings.username': 'acme',
        'settings.password': 'yanlis-parola',
        version: '0',
      })
      expect(saved.status).toBe(303)
      const { provider, dump } = row()
      expect(provider).toMatchObject({ credentials_ref: 'edocument.demo.live', is_active: 0 })
      expect(JSON.parse(String(provider.settings))).toEqual({ 'service-url': 'https://demo.invalid/v2', username: 'acme', package: 'b' })
      expect(dump).toContain('edocument.demo.live.password')
      expect(dump).not.toContain('yanlis-parola')
      expect((await web.get('/edocument/provider?provider=demo&environment=live')).text).not.toContain('yanlis-parola')
      expect((await connection('demo', 'live')).fields.find((f) => f.key === 'password')).toMatchObject({ value: '', isSet: true })
      // Kaydetmek etkinleştirmez.
      expect((await connection('test', 'test')).isActive).toBe(true)
    })

    it('bağlantı sınanır; boş bırakılan şifre değişmez', async () => {
      const check = async () => {
        expect((await web.post('/edocument/provider/test', demo)).status).toBe(303)
        expect((await connection('demo', 'live')).test.status).toBe('running')
        await settle()
        return (await connection('demo', 'live')).test
      }
      expect(await check()).toMatchObject({ status: 'failed', message: 'acme oturum açamadı.' })
      await run('update-provider-settings', { ...demo, settings: { password: 'dogru-parola' }, version: 1 })
      expect((await connection('demo', 'live')).test.status).toBe('')
      await run('update-provider-settings', { ...demo, settings: { password: '', username: 'acme2' }, version: 2 })
      expect(await check()).toMatchObject({ status: 'ok', message: '' })
      await expect(run('test-provider-connection', { providerCode: 'demo', environment: 'test' })).rejects.toThrow('Önce')
    })

    it('entegratör değişince yeni belge yenisinden gider, eski belge gönderenden izlenir; geri dönülebilir', async () => {
      const old = await post(await draft(bora))
      await settle()
      expect((await docOf(old.id)).status).toBe('sent')

      await run('update-provider-settings', { ...demo, activate: true, version: 3 })
      expect((await connection('test', 'test')).isActive).toBe(false)
      // Test entegratörünün mükellef bilgisi geçersiz sayılır ve yeniden sorulur.
      await expect(post(await draft(bora))).rejects.toThrow('henüz sorgulanmadı')
      await settle()
      const fresh = await post(await draft(bora))
      await settle()
      const refs = () => {
        const db = new Database(harness.dbFile, { readonly: true })
        try {
          return db
            .prepare('SELECT provider_code, provider_environment, provider_ref FROM edocument_documents WHERE source_id IN (?, ?) ORDER BY document_no')
            .all(old.id, fresh.id) as Array<Record<string, string>>
        } finally {
          db.close()
        }
      }
      expect(refs()).toEqual([
        expect.objectContaining({ provider_code: 'test', provider_environment: 'test' }),
        expect.objectContaining({
          provider_code: 'demo',
          provider_environment: 'live',
          provider_ref: expect.stringContaining('demo:live:https://demo.invalid/v2:'),
        }),
      ])
      await harness.runSchedule('edocument.poll-documents')
      await settle()
      expect((await docOf(old.id)).history[0]!.message).toBe('Belge alıcıya ulaştı.')
      expect((await docOf(fresh.id)).history[0]!.message).toBe('Demo: live')

      // Geçici hatada bekleyen belge, entegratör değişse de ilk gönderildiği yere gider.
      await run('update-provider-settings', { providerCode: 'test', environment: 'test', activate: true, version: (await connection('test', 'test')).version })
      await settle()
      const waiting = await post(await draft(bora, {}, { notes: '[test:gecici-hata]' }))
      await harness.drainOutbox()
      await harness.drainJobs()
      expect((await docOf(waiting.id)).retryCount).toBe(1)
      const back = await connection('demo', 'live')
      expect(back.fields.find((f) => f.key === 'username')!.value).toBe('acme2')
      await run('update-provider-settings', { ...demo, activate: true, version: back.version })
      await harness.drainJobs(true)
      expect(await docOf(waiting.id)).toMatchObject({ status: 'queued', retryCount: 2 })
    })

    it('etkin entegratörün modülü kaldırıldıysa belge gerekçesiyle hatalı olur, ekran uyarır', async () => {
      const db = new Database(harness.dbFile)
      db.prepare("UPDATE edocument_providers SET provider_code = 'kaldirilan' WHERE is_active = 1").run()
      db.close()
      const posted = await post(await draft(bora))
      await settle()
      expect(await docOf(posted.id)).toMatchObject({ status: 'error', statusDetail: expect.stringContaining('modülü kurulu değil') })
      expect((await web.get('/edocument/provider')).text).toContain('Etkin entegratör kurulu değil')
    })
  })

  it('alıcının TCKN’si belge, mükellef, fatura, olay, iş ve denetim kayıtlarının hiçbirinde açık durmaz', () => {
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      const document = db.prepare("SELECT receiver_vkn FROM edocument_documents WHERE receiver_name LIKE 'Ayşe%'").get() as { receiver_vkn: string }
      expect(document.receiver_vkn).toMatch(/^enc1:/)
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
      const leaks = tables.filter(({ name }) => db.prepare(`SELECT * FROM "${name}"`).all().some((row) => JSON.stringify(row).includes(ayseTckn)))
      expect(leaks.map((x) => x.name)).toEqual([])
    } finally {
      db.close()
    }
  })
})
