/**
 * edocument modülü · gelen kutusu, e-İrsaliye ve önizleme (Modül Kitapçığı edocument, iş kuralları 11–13; ADR-0044).
 * Test entegratörünün gelen kutusunda bir temel fatura, bir ticari fatura ve bir irsaliye vardır.
 */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
const SENDER = '1234567808'

interface Inbox {
  id: string
  version: number
  kind: string
  documentNo: string
  status: string
  response: string
  responseState: string
  responseError: string
  responseLines: Array<{ lineNo: string; received: string; rejected: string }>
  target: { type: string; id: string; number: string } | null
  canRespond: boolean
  canConvert: boolean
}
interface Doc {
  id: string
  version: number
  kind: string
  documentNo: string
  status: string
  statusDetail: string
  sourceNo: string
}
interface Transfer {
  id: string
  version: number
  number: string
  type: string
  status: string
  partnerId: string
  lines: Array<{ variantId: string; qtyDemand: string }>
}

describe('e-Belge · gelen kutusu ve e-İrsaliye', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let adminId: string
  let taxOfficeId: string
  let districtId: string
  let warehouseId: string
  let screw: string
  let docs: Record<'basic' | 'commercial' | 'despatch', string>

  const call = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const ask = <T>(name: string, input: unknown = {}) => harness.query<T>(name, input, companyId)
  const run = <T>(name: string, input: unknown) => call<T>(`edocument.${name}.v1`, input)
  const q = <T>(name: string, input: unknown = {}) => ask<T>(`edocument.${name}.v1`, input)
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      expect(await harness.drainOutbox()).toMatchObject({ retried: 0, dead: 0 })
      expect(await harness.drainJobs()).toMatchObject({ retried: 0, dead: 0 })
    }
  }
  const settings = async (patch: Record<string, unknown>) => run('update-settings', { ...patch, version: (await q<{ version: number }>('get-settings')).version })
  const inbox = (id: string) => q<Inbox>('get-inbox-document', { id })
  const page = (kind: string, view?: string) =>
    q<{ rows: Inbox[]; total: number }>('page-inbox', { kind, ...(view ? { view } : {}), grid: { page: 1, size: 20, filters: {} } })
  const act = async <T = Inbox>(name: string, id: string, input: Record<string, unknown> = {}) => run<T>(name, { id, version: (await inbox(id)).version, ...input })
  const sql = <T>(text: string, ...args: unknown[]): T[] => {
    const db = new Database(harness.dbFile)
    try {
      const s = db.prepare(text)
      return (s.reader ? s.all(...args) : (s.run(...args), [])) as T[]
    } finally {
      db.close()
    }
  }
  const partner = async (name: string, over: Record<string, unknown>) => {
    const { id } = await call<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'TR', roles: ['customer'], ...over })
    await call('contacts.save-partner-address.v1', { partnerId: id, type: 'invoice', line1: 'Atatürk Cad. No 5', cityCode: 'TR-34', districtId, countryCode: 'TR' })
    await settle()
    return id
  }
  const transfer = async (type: string, qty: string, over: Record<string, unknown> = {}) => {
    const t = await call<Transfer>('stock.create-transfer.v1', { type, warehouseId, scheduledDate: TODAY, lines: [{ variantId: screw, qty, ...(type === 'receipt' ? { unitCost: '2' } : {}) }], ...over })
    await call('stock.confirm-transfer.v1', { id: t.id })
    const { transfer: done } = await call<{ transfer: Transfer }>('stock.validate-transfer.v1', { id: t.id })
    await settle()
    return done
  }
  const despatchOf = async (transferId: string) => {
    const d = await q<Doc | null>('get-document-status-by-source', { module: 'stock', type: 'transfer', id: transferId })
    return d && q<Doc>('get-document', { id: d.id })
  }
  const xmlOf = async (id: string) => (await q<{ xml: string }>('get-document-xml', { id })).xml

  beforeAll(async () => {
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'product', 'finance', 'stock', 'edocument'],
      env: { ATLAS_EMBEDDED_WORKER: 'false', ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    adminId = (await ask<Array<{ id: string; email: string }>>('base.list-users.v1')).find((u) => u.email === ADMIN.email)!.id
    taxOfficeId = (await ask<Array<{ id: string }>>('base.list-tax-offices.v1'))[0]!.id
    districtId = (await ask<Array<{ id: string }>>('base.list-districts.v1', { cityCode: 'TR-34' }))[0]!.id
    const c = await ask<{ id: string; version: number }>('base.get-company.v1')
    await call('base.update-company.v1', { id: c.id, version: c.version, code: 'ACME', legalName: 'Acme Ticaret A.Ş.', taxNumber: '9876543217', taxOffice: 'Kadıköy', address: 'Bağdat Cad. No 1' })
    warehouseId = (await call<{ id: string }>('stock.create-warehouse.v1', { code: 'ANA', name: 'Ana Depo' })).id
    const p = await call<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { name: 'Vida', type: 'stockable', uomCode: 'C62' })
    await call('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    screw = p.variants[0]!.id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('gelen kutusu e-Belge açılınca çalışır; e-İrsaliye serisiz açılmaz', async () => {
    await expect(run('sync-inbox', {})).rejects.toThrow('başlangıç tarihi girin')
    await harness.runSchedule('edocument.sync-inbox')
    await settle()
    expect((await page('efatura')).total).toBe(0)
    const open = { efaturaSince: '2025-01-01', senderCity: 'İstanbul', senderDistrict: 'Kadıköy' }
    await expect(settings({ ...open, eirsaliyeSince: '2025-01-01' })).rejects.toThrow('Geçersiz girdi')
    await run('create-series', { kind: 'eirsaliye', prefix: 'IRS', year: Number(TODAY.slice(0, 4)) })
    await settings({ ...open, eirsaliyeSince: '2025-01-01', inboxUserIds: [adminId] })
    await settle()
  })

  it('belgeler bir kez alınır, türüne göre listelenir ve seçilen kullanıcıya bildirilir', async () => {
    expect((await web.post('/edocument/inbox-efatura/sync')).status).toBe(303)
    await settle()
    const [invoices, despatches] = [await page('efatura'), await page('eirsaliye')]
    expect([invoices.total, despatches.total]).toEqual([2, 1])
    await harness.runSchedule('edocument.sync-inbox')
    await settle()
    expect((await page('efatura')).total).toBe(2)
    docs = {
      basic: invoices.rows.find((r) => r.documentNo.endsWith('1'))!.id,
      commercial: invoices.rows.find((r) => r.documentNo.endsWith('2'))!.id,
      despatch: despatches.rows[0]!.id,
    }
    expect(await inbox(docs.basic)).toMatchObject({ status: 'new', responseState: '', canRespond: false, canConvert: true })
    expect(await inbox(docs.commercial)).toMatchObject({ responseState: 'waiting', canRespond: true })
    expect(sql("SELECT title FROM core_notifications WHERE kind = 'edocument.inbox-received' AND user_id = ?", adminId)).toEqual([{ title: '3 yeni e-belge geldi' }])
    // VKN tabloda açık yazılmaz.
    expect(JSON.stringify(sql('SELECT * FROM edocument_inbox'))).not.toContain(SENDER)
    expect(JSON.stringify(sql('SELECT * FROM edocument_inbox_contents'))).not.toContain(SENDER)

    const list = (await web.get('/edocument/inbox-efatura')).text
    expect(list).toContain('Örnek Tedarik Sanayi A.Ş.')
    expect(list).toContain('Yanıt bekliyor')
    expect((await web.get('/edocument/inbox-eirsaliye?view=waiting')).text).toContain('ORI2026000000001')
    expect((await web.get('/edocument/workspace')).text).toContain('İncele ve yanıtla')
    const preview = await web.get(`/edocument/inbox-efatura/${docs.basic}/preview`)
    expect(preview.text).toContain('Çelik vida M6')
    expect(preview.text).toContain('720,00')
    expect((await web.get(`/edocument/inbox-efatura/${docs.basic}/xml`)).text).toContain('<cbc:ProfileID>TEMELFATURA')
    const pdf = await web.get(`/edocument/inbox-efatura/${docs.basic}/pdf`)
    expect(pdf.headers.get('content-type')).toContain('application/pdf')
    expect(pdf.text.startsWith('%PDF-')).toBe(true)
  })

  it('e-Faturadan taslak alış faturası açılır, tedarikçi kartı yoksa oluşur; taslak silinirse yeniden dönüşür', async () => {
    await expect(act('respond-inbox', docs.basic, { accept: true })).rejects.toThrow('Temel faturaya')
    const html = (await web.get(`/edocument/inbox-efatura/${docs.basic}`)).text
    expect(html).toContain('Alış faturası oluştur')
    const { document, warnings } = await act<{ document: Inbox; warnings: string[] }>('convert-inbox', docs.basic, {})
    expect(warnings).toEqual([])
    expect(document).toMatchObject({ status: 'converted', canConvert: false, target: { type: 'bill' } })
    const bill = await ask<{ id: string; version: number; status: string; supplierInvoiceNo: string; notes: string; partnerId: string; lines: unknown[] }>('finance.get-vendor-bill.v1', { id: document.target!.id })
    expect(bill).toMatchObject({ status: 'draft', supplierInvoiceNo: 'ORN2026000000001' })
    expect(bill.lines).toHaveLength(2)
    expect(bill.notes).toContain('Sipariş no: ORN-SIP-1')
    expect(await ask('contacts.get-partner.v1', { id: bill.partnerId })).toMatchObject({ name: 'Örnek Tedarik Sanayi A.Ş.' })
    await expect(act('convert-inbox', docs.basic)).rejects.toThrow('zaten kayda dönüştürüldü')

    await call('finance.delete-vendor-bill.v1', { id: bill.id, version: bill.version })
    expect(await inbox(docs.basic)).toMatchObject({ status: 'new', target: null, canConvert: true })
    const again = await web.post(`/edocument/inbox-efatura/${docs.basic}/convert`, { version: String((await inbox(docs.basic)).version), line_0: '1', variant_0: screw, line_1: '2', variant_1: '' })
    expect(again.text).toContain('Taslak alış faturası açıldı')
    const second = (await inbox(docs.basic)).target!
    expect(second.id).not.toBe(bill.id)
    expect((await ask<{ lines: Array<{ variantId: string | null }> }>('finance.get-vendor-bill.v1', { id: second.id })).lines[0]!.variantId).toBe(screw)
  })

  it('ticari fatura gerekçeyle reddedilir; iletilemeyen yanıt yeniden verilir, reddedilen belge dönüştürülmez', async () => {
    const id = docs.commercial
    await expect(act('respond-inbox', id, { accept: false })).rejects.toThrow('Geçersiz girdi')
    await act('respond-inbox', id, { accept: false, reason: 'Fiyat hatalı [test:kalici-hata]' })
    await settle()
    expect(await inbox(id)).toMatchObject({ responseState: 'failed', canRespond: true })
    expect((await web.get(`/edocument/inbox-efatura/${id}`)).text).toContain('Yanıt iletilemedi')
    // Dönüştürme ekranı ürün eşleşmesini önceki belgeden hazır getirir.
    expect(await q('get-inbox-conversion', { id })).toMatchObject({ blocker: '', partner: { name: 'Örnek Tedarik Sanayi A.Ş.' }, lines: [{ variantId: screw }, { variantId: '' }] })

    const sent = await web.post(`/edocument/inbox-efatura/${id}/respond`, { version: String((await inbox(id)).version), accept: 'false', reason: 'Fiyat hatalı' })
    expect(sent.status).toBe(303)
    await settle()
    expect(await inbox(id)).toMatchObject({ response: 'rejected', responseState: 'sent', canRespond: false, canConvert: false })
    await expect(act('convert-inbox', id)).rejects.toThrow('Reddedilen belge')
    expect((await page('efatura', 'rejected')).total).toBe(1)
    expect((await page('efatura', 'todo')).total).toBe(0)
  })

  it('e-İrsaliye kısmen kabul edilir; mal kabul yalnızca kabul edilen miktarla açılır', async () => {
    const id = docs.despatch
    await expect(act('respond-inbox', id, { accept: true, lines: [{ lineNo: '1', rejected: '201' }], reason: 'x' })).rejects.toThrow('Geçersiz girdi')
    await expect(act('respond-inbox', id, { accept: true, lines: [{ lineNo: '1', rejected: '10' }] })).rejects.toThrow('Geçersiz girdi')
    const post = await web.post(`/edocument/inbox-eirsaliye/${id}/respond`, { version: String((await inbox(id)).version), accept: 'true', reason: 'Hasarlı', line_0: '1', rejected_0: '10' })
    expect(post.status).toBe(303)
    await settle()
    expect(await inbox(id)).toMatchObject({ response: 'accepted', responseState: 'sent', responseLines: [{ received: '190.000', rejected: '10.000' }] })

    const { document } = await act<{ document: Inbox }>('convert-inbox', id, { lines: [{ lineNo: '1', variantId: screw }] })
    expect(document.target).toMatchObject({ type: 'receipt' })
    expect(await ask<Transfer>('stock.get-transfer.v1', { id: document.target!.id })).toMatchObject({ type: 'receipt', lines: [{ variantId: screw, qtyDemand: '190.000' }] })
    expect((await web.get(`/edocument/inbox-eirsaliye/${id}`)).text).toContain(`Mal kabul ${document.target!.number}`)

    // İptal edilen kabulün yerine belge, elle açılmış kabule bağlanır.
    await call('stock.cancel-transfer.v1', { id: document.target!.id })
    const { partnerId } = await ask<Transfer>('stock.get-transfer.v1', { id: document.target!.id })
    const own = await call<Transfer>('stock.create-transfer.v1', { type: 'receipt', warehouseId, scheduledDate: TODAY, partnerId, lines: [{ variantId: screw, qty: '190', unitCost: '2' }] })
    await call('stock.confirm-transfer.v1', { id: own.id })
    const linked = await act<{ document: Inbox }>('convert-inbox', id, { targetId: own.id })
    expect(linked.document.target).toMatchObject({ id: own.id, number: own.number })
  })

  it('yanıt süresi dolan belge kabul edilmiş sayılır; belge yok sayılıp geri alınır', async () => {
    const id = docs.commercial
    sql("UPDATE edocument_inbox SET response = '', response_state = 'waiting', response_deadline = ? WHERE id = ?", TODAY, id)
    await harness.runSchedule('edocument.sync-inbox')
    await settle()
    expect(sql("SELECT title FROM core_notifications WHERE kind = 'edocument.inbox-deadline'")).toEqual([{ title: 'ORN2026000000002 için yanıt süresi doluyor' }])
    sql("UPDATE edocument_inbox SET response_deadline = '2026-01-01' WHERE id = ?", id)
    await expect(act('respond-inbox', id, { accept: true })).rejects.toThrow('Yanıt süresi doldu')
    await harness.runSchedule('edocument.sync-inbox')
    await settle()
    expect(await inbox(id)).toMatchObject({ response: 'accepted', responseState: 'expired' })
    const version = async () => String((await inbox(id)).version)
    await web.post(`/edocument/inbox-efatura/${id}/ignore`, { version: await version(), ignored: 'true' })
    expect(await inbox(id)).toMatchObject({ status: 'ignored', canConvert: false })
    await web.post(`/edocument/inbox-efatura/${id}/ignore`, { version: await version(), ignored: 'false' })
    expect(await inbox(id)).toMatchObject({ status: 'new', canConvert: true })
  })

  it('yanıt bekleyen fatura tek adımda kabul edilip kaydedilir; aynı numaralı fatura varsa ona bağlanır', async () => {
    const id = docs.commercial
    const reopen = () => sql("UPDATE edocument_inbox SET response = '', response_state = 'waiting', response_deadline = ? WHERE id = ?", TODAY, id)
    reopen()
    const work = await q<{ items: Array<{ work: string; id: string; daysLeft: number }> }>('get-worklist')
    // Bugün dolan yanıt süresi listenin başındadır; aynı belge ayrıca "kayda al" işi olmaz.
    expect(work.items[0]).toMatchObject({ work: 'answer', id, daysLeft: 0 })
    expect(work.items.filter((i) => i.id === id)).toHaveLength(1)
    expect((await web.get(`/edocument/inbox-efatura/${id}`)).text).toContain('Kabul et ve alış faturası oluştur')
    const done = await web.post(`/edocument/inbox-efatura/${id}/convert`, { version: String((await inbox(id)).version), accept: 'true', line_0: '1', variant_0: screw, line_1: '2', variant_1: '' })
    expect(done.text).toContain('Taslak alış faturası açıldı')
    await settle()
    const first = await inbox(id)
    expect(first).toMatchObject({ status: 'converted', response: 'accepted', responseState: 'sent' })
    await expect(act('convert-inbox', id, { accept: true })).rejects.toThrow()

    // Belge yeniden açılırsa aynı numaralı fatura hazır seçilir; ikinci borç açılmaz.
    sql("UPDATE edocument_inbox SET status = 'new', target_type = '', target_id = '' WHERE id = ?", id)
    const { candidates } = await q<{ candidates: Array<{ id: string; sameNumber: boolean }> }>('get-inbox-conversion', { id })
    expect(candidates[0]).toMatchObject({ id: first.target!.id, sameNumber: true })
    expect((await web.get(`/edocument/inbox-efatura/${id}`)).text).toContain('İkinci kez borç yazılmaması için')
    const linked = await act<{ document: Inbox }>('convert-inbox', id, { targetId: first.target!.id })
    expect(linked.document.target).toMatchObject({ id: first.target!.id })
  })

  it('sevk doğrulanınca e-İrsaliye doğar; eksik taşıma bilgisi sevkte tamamlanıp yeniden gönderilir', async () => {
    await transfer('receipt', '100')
    const partnerId = await partner('Bora Bilişim A.Ş.', { taxNumber: '4000001376', taxOfficeId })
    const t = await transfer('delivery', '5', { partnerId })
    const doc = (await despatchOf(t.id))!
    expect(doc).toMatchObject({ kind: 'eirsaliye', status: 'error', sourceNo: t.number })
    expect(doc.statusDetail).toMatch(/plaka/i)
    expect(doc.documentNo).toMatch(/^IRS\d{13}$/)
    const screen = (await web.get(`/stock/transfers/${t.id}`)).text
    expect(screen).toContain(doc.documentNo)
    expect(screen).toContain('Taşıma bilgisini kaydet')
    const { version } = await ask<Transfer>('stock.get-transfer.v1', { id: t.id })
    const saved = await web.post(`/stock/transfers/${t.id}/transport`, { version: String(version), vehiclePlate: '34 ABC 123', driverName: 'Can Demir', driverNationalId: '10000000146' })
    expect(saved.status).toBe(303)
    await run('resend-document', { id: doc.id, version: doc.version })
    await settle()
    await harness.runSchedule('edocument.poll-documents')
    await settle()
    const sent = (await despatchOf(t.id))!
    expect(sent).toMatchObject({ status: 'accepted', documentNo: doc.documentNo })
    const xml = await xmlOf(sent.id)
    expect(xml).toContain('<cbc:FamilyName>Demir</cbc:FamilyName>')
    expect(xml).toContain('34ABC123')

    expect((await web.get('/edocument/eirsaliye')).text).toContain(doc.documentNo)
    expect((await web.get(`/edocument/eirsaliye/${doc.id}`)).text).toContain('Belge içeriği')
    expect((await web.get(`/edocument/eirsaliye/${doc.id}/preview`)).text).toContain('Can Demir')
    // Logo yalnızca bizim düzenlediğimiz belgeye basılır, gelen belgeye basılmaz.
    const logo = new Uint8Array(await sharp({ create: { width: 60, height: 20, channels: 3, background: '#1155aa' } }).png().toBuffer())
    await harness.dispatch('base.set-company-logo.v1', { id: companyId, name: 'logo.png', data: logo }, companyId)
    const pdf = (await web.get(`/edocument/eirsaliye/${doc.id}/pdf`)).text
    expect([pdf.startsWith('%PDF-'), pdf.includes('/Subtype /Image')]).toEqual([true, true])
    expect((await web.get(`/edocument/inbox-efatura/${docs.basic}/pdf`)).text).not.toContain('/Subtype /Image')
  })

  it('kullanıcı olmayan alıcının irsaliyesi sanal alıcıya gider; carisiz çıkışta düzenlenmez', async () => {
    const partnerId = await partner('Ayşe Yılmaz', { kind: 'person', nationalId: '10000000146' })
    const t = await transfer('delivery', '1', { partnerId, vehiclePlate: '34ABC123', driverName: 'Can Demir', driverNationalId: '10000000146' })
    await harness.runSchedule('edocument.poll-documents')
    await settle()
    const doc = (await despatchOf(t.id))!
    expect(doc.status).toBe('delivered')
    expect(await xmlOf(doc.id)).toContain('Yılmaz')
    expect(await despatchOf((await transfer('delivery', '1')).id)).toBeNull()
  })

  it('e-İrsaliyeden önce tamamlanan sevke elle düzenlenir', async () => {
    const partnerId = await partner('Cem Yapı', { kind: 'person', nationalId: '11111111110' })
    await settings({ eirsaliyeSince: '' })
    const t = await transfer('delivery', '1', { partnerId, vehiclePlate: '34ABC123', driverName: 'Can Demir', driverNationalId: '10000000146' })
    expect(await despatchOf(t.id)).toBeNull()
    await settings({ eirsaliyeSince: '2025-01-01' })
    expect((await web.get(`/stock/transfers/${t.id}`)).text).toContain(`/edocument/eirsaliye/new?transfer=${t.id}`)
    expect((await web.get(`/edocument/eirsaliye/new?transfer=${t.id}`)).status).toBe(200)
    expect((await web.post('/edocument/eirsaliye', { transferId: t.id })).status).toBe(303)
    expect(await despatchOf(t.id)).toMatchObject({ sourceNo: t.number })
    expect((await web.post('/edocument/eirsaliye', { transferId: t.id })).status).toBe(422)
  })

  it('ayar ekranı bildirim alıcısını saklar', async () => {
    const html = (await web.get('/edocument/settings')).text
    expect(html).toContain('Gelen belge bildirimleri')
    expect(html).toContain('name="eirsaliyeSince"')
    const s = await q<Record<string, unknown>>('get-settings')
    const form = Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== 'object').map(([k, v]) => [k, String(v)]))
    expect((await web.post('/edocument/settings', form)).status).toBe(303)
    expect(await q('get-settings')).toMatchObject({ inboxUserIds: [], eirsaliyeSince: '2025-01-01' })
  })
})
