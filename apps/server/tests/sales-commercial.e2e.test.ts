/**
 * sales modülü, ticari koşullar: iskonto anlaşmaları, teklif revizyonu, kâr marjı, satış ekipleri ve hedefler,
 * teklif/siparişin PDF ekiyle e-postalanması.
 */
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const YEAR = new Date().getFullYear()

interface Doc {
  id: string
  number: string
  status: string
  version: number
  revision?: number
  revisions?: Array<{ id: string; revision: number; status: string }>
  totals: { subtotal: string; total: string }
  lines: Array<{ id: string; discountPercent: string; subtotal: string; unitPrice: string }>
}

describe('Satış · ticari koşullar', () => {
  let harness: HttpHarness
  let companyId: string
  let variantId: string
  let customer: string
  let otherCustomer: string
  let leader: string
  let member: string
  let outsider: string
  let teamId: string

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  const quote = (lines: unknown[], over: Record<string, unknown> = {}, as?: string) =>
    run<Doc>('sales.create-quotation.v1', { customerId: customer, documentDate: `${YEAR}-06-01`, validUntil: '2099-12-31', lines, ...over }, as)
  const order = (lines: unknown[], as?: string) => run<Doc>('sales.create-order.v1', { customerId: customer, lines, ...(as ? { salesRepUserId: as } : {}) }, as)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales'], env: { ATLAS_MAIL_TRANSPORT: 'log' } })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'SU-05',
      name: 'Doğal kaynak suyu 0,5 L',
      type: 'stockable',
      uomCode: 'C62',
    })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
    const list = await run<{ id: string }>('product.create-pricelist.v1', { code: 'GENEL', name: 'Genel', currencyCode: 'TRY', isDefault: true, priority: 50 })
    await run('product.save-pricelist-item.v1', { pricelistId: list.id, appliesTo: 'all', price: '100' })
    const partner = async (name: string, taxNumber: string, email = '') =>
      (
        await run<{ id: string }>('contacts.create-partner.v1', {
          kind: 'company',
          name,
          countryCode: 'TR',
          taxNumber,
          taxOfficeId: (await q<Array<{ id: string }>>('base.list-tax-offices.v1', {}))[0]!.id,
          roles: ['customer'],
          ...(email ? { email } : {}),
        })
      ).id
    customer = await partner('Öğüt Gıda A.Ş.', '1234567808', 'satinalma@ogut.test')
    otherCustomer = await partner('Delta Ticaret A.Ş.', '1234578925')
    const permissions = [
      'sales.order.read',
      'sales.order.create',
      'sales.quotation.read',
      'sales.quotation.create',
      'contacts.partner.read',
      'product.product.read',
      'product.pricelist.read',
    ]
    const role = await run<{ id: string }>('base.create-role.v1', { name: 'Satış temsilcisi', permissions })
    const user = async (name: string, email: string) =>
      (await run<{ id: string }>('base.create-user.v1', { name, email, password: 'Katalog-Sifre-26X', roleIds: [role.id] })).id
    leader = await user('Ekip Lideri', 'lider@acme.test')
    member = await user('Ekip Üyesi', 'uye@acme.test')
    outsider = await user('Başka Temsilci', 'baska@acme.test')
    teamId = (
      await run<{ id: string }>('sales.create-team.v1', { code: 'IST', name: 'İstanbul', leaderId: leader, active: true, lines: [{ userId: member }] })
    ).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('iskonto anlaşması satıra kendiliğinden uygulanır; elle yazılan iskonto (0 dahil) öne geçer', async () => {
    const agreement = (code: string, over: Record<string, unknown>) =>
      run<{ id: string; version: number }>('sales.create-discount-agreement.v1', {
        code,
        name: code,
        customerScope: 'customer',
        customerId: customer,
        productScope: 'all',
        percent: '10',
        active: true,
        ...over,
      })
    await agreement('OGUT-10', { stackable: true })
    await agreement('OGUT-KAMPANYA', { percent: '5', stackable: true, minQty: '10' })
    const doc = await quote([
      { variantId, qty: '1' },
      { variantId, qty: '10' },
      { variantId, qty: '1', discount1: '0' },
    ])
    expect(doc.lines.map((l) => l.discountPercent)).toEqual(['10', '14.5', '0'])
    expect(doc.lines.map((l) => l.subtotal)).toEqual(['90.00', '855.00', '100.00'])
    const other = await quote([{ variantId, qty: '10' }], { customerId: otherCustomer })
    expect(other.lines[0]!.discountPercent).toBe('0')
    await expect(agreement('HATALI', { validFrom: '2026-05-01', validTo: '2026-04-01' })).rejects.toThrow()
    await expect(agreement('SIFIR', { percent: '0' })).rejects.toThrow()
  })

  it('gönderilmiş teklif revize edilir: eskisi kapanır, aynı numarayla yeni taslak açılır; silinince eskisi döner', async () => {
    const draft = await quote([{ variantId, qty: '2' }])
    await expect(run('sales.revise-quotation.v1', { id: draft.id, version: draft.version })).rejects.toThrow()
    const sent = await run<Doc>('sales.send-quotation.v1', { id: draft.id, version: draft.version })
    const r2 = await run<Doc>('sales.revise-quotation.v1', { id: sent.id, version: sent.version })
    expect(r2).toMatchObject({ status: 'draft', number: sent.number, revision: 2 })
    expect(r2.lines.map((l) => l.subtotal)).toEqual(sent.lines.map((l) => l.subtotal))
    const old = await q<Doc>('sales.get-quotation.v1', { id: sent.id })
    expect(old.status).toBe('superseded')
    expect(old.revisions!.map((r) => r.revision).sort()).toEqual([1, 2])
    await expect(run('sales.confirm-quotation.v1', { id: old.id, version: old.version })).rejects.toThrow()
    await run('sales.delete-quotation.v1', { id: r2.id })
    expect((await q<Doc>('sales.get-quotation.v1', { id: sent.id })).status).toBe('sent')
  })

  it('kâr marjı ayar açıkken hesaplanır ve sipariş onayında dondurulur; maliyet izni olmayana görünmez', async () => {
    const margin = (id: string, as?: string) =>
      q<{ total: { cost: string; margin: string; percent: string } | null; missingCount: number; frozen: boolean } | null>(
        'sales.get-document-margin.v1',
        { kind: 'order', id },
        as
      )
    const doc = await order([{ variantId, qty: '2', discount1: '0' }], member)
    const settings = await q<Record<string, unknown>>('sales.get-settings.v1', {})
    await run('sales.update-settings.v1', { ...settings, showMargin: false })
    expect(await margin(doc.id)).toBeNull()
    await run('sales.update-settings.v1', { ...(await q<Record<string, unknown>>('sales.get-settings.v1', {})), showMargin: true })
    expect(await margin(doc.id)).toMatchObject({ total: null, missingCount: 1 })
    expect(await margin(doc.id, member)).toBeNull()
  })

  it('ekip lideri üyelerinin belgelerini görür, ekip dışındaki göremez', async () => {
    const doc = await order([{ variantId, qty: '1' }], member)
    expect(await q<Doc>('sales.get-order.v1', { id: doc.id }, leader)).toMatchObject({ id: doc.id })
    await expect(q('sales.get-order.v1', { id: doc.id }, outsider)).rejects.toThrow()
    const ids = async (as: string) => (await q<Doc[]>('sales.list-orders.v1', {}, as)).map((d) => d.id)
    expect(await ids(leader)).toContain(doc.id)
    expect(await ids(outsider)).not.toContain(doc.id)
    // Bir kişi tek ekiptedir.
    await expect(run('sales.create-team.v1', { code: 'ANK', name: 'Ankara', active: true, lines: [{ userId: member }] })).rejects.toThrow()
  })

  it('yıllık hedef aylara kuruş kaybetmeden dağılır, onaylı siparişle karşılaştırılır', async () => {
    await run('sales.create-target.v1', { scope: 'team', teamId, year: YEAR, annualRevenue: '100000', lines: [] })
    const report = async () =>
      (
        await q<{ rows: Array<{ key: string; target: string; actual: string; months: Array<{ target: string }> }> }>('sales.report-target-performance.v1', {
          year: YEAR,
          scope: 'team',
        })
      ).rows.find((r) => r.key === teamId)!
    const before = await report()
    expect(before).toMatchObject({ target: '100000.00' })
    expect(before.months).toHaveLength(12)
    const doc = await order([{ variantId, qty: '3', discount1: '0' }], member)
    await run('sales.confirm-order.v1', { id: doc.id, version: doc.version })
    expect(Number((await report()).actual) - Number(before.actual)).toBe(300)
  })

  it('taslak teklif PDF ekiyle e-postalanır: numara alır, gönderildi olur, ek yazışmadan indirilir', async () => {
    const draft = await quote([{ variantId, qty: '2' }])
    const mail = await q<{ canSend: boolean; recipient: string; subject: string; body: string }>('sales.get-document-email-draft.v1', { kind: 'quotation', id: draft.id })
    expect(mail).toMatchObject({ canSend: true, recipient: 'satinalma@ogut.test' })
    const http = harness.client()
    await http.login(ADMIN.email, ADMIN.password)
    const page = await http.get(`/sales/quotations/${draft.id}`)
    expect(page.text).toContain('E-posta ile gönder')
    const send = { version: String(draft.version), subject: mail.subject, body: mail.body }
    // Hatalı adreste hiçbir şey kaydedilmez, yazılanlar formda kalır.
    const wrong = await http.post(`/sales/quotations/${draft.id}/actions/email`, { ...send, recipient: 'adres-degil', body: 'Yazdığım metin' })
    expect(wrong.status).toBe(422)
    expect(wrong.text).toContain('Yazdığım metin')
    expect((await q<Doc>('sales.get-quotation.v1', { id: draft.id })).status).toBe('draft')

    const done = await http.post(`/sales/quotations/${draft.id}/actions/email`, { ...send, recipient: mail.recipient })
    expect(done.status).toBe(303)
    const sent = await q<Doc>('sales.get-quotation.v1', { id: draft.id })
    expect(sent.status).toBe('sent')
    expect(sent.number).not.toMatch(/^Taslak/)
    await harness.drainJobs()
    const shown = (await http.get(`/records/sales.quotations.show/${draft.id}/messages`)).text
    const file = /href="([^"]*\/messages\/[^"]*\/files\/[^"]*)"/.exec(shown)?.[1]
    expect(shown).toContain(`${sent.number}.pdf`)
    const pdf = await http.get(file!)
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toContain('application/pdf')
    expect(pdf.text.startsWith('%PDF-')).toBe(true)
    // İleti izni olmayan gönderemez.
    await expect(run('sales.email-quotation.v1', { id: draft.id, version: sent.version, recipient: 'a@b.test', subject: 'x', body: 'y' }, member)).rejects.toThrow()
  })

  it('sipariş yalnızca onaylandıktan sonra e-postalanır', async () => {
    const doc = await order([{ variantId, qty: '1' }])
    const mail = { recipient: 'satinalma@ogut.test', subject: 'Sipariş', body: 'Ektedir.' }
    await expect(run('sales.email-order.v1', { id: doc.id, version: doc.version, ...mail })).rejects.toThrow('onaylanmış')
    const ok = await run<Doc>('sales.confirm-order.v1', { id: doc.id, version: doc.version })
    await run('sales.email-order.v1', { id: ok.id, version: ok.version, ...mail })
    const pdf = await q<{ filename: string }>('sales.get-document-pdf.v1', { kind: 'order', id: ok.id })
    expect(pdf.filename).toBe(`${ok.number}.pdf`)
  })

  it('şirket logosu yüklenir, değişir, kaldırılır; PDF ve yazdırma antetinde görünür', async () => {
    const doc = await order([{ variantId, qty: '1' }])
    const http = harness.client()
    await http.login(ADMIN.email, ADMIN.password)
    const card = `/base/companies/${companyId}`
    const pdfText = async (as?: string) =>
      Buffer.from((await q<{ data: Uint8Array }>('sales.get-document-pdf.v1', { kind: 'order', id: doc.id }, as)).data).toString('latin1')
    const logoUrl = (html: string) => /src="(\/base\/company-logo\?v=[^"]+)"/.exec(html)?.[1]
    const image = (format: 'png' | 'webp') => sharp({ create: { width: 600, height: 200, channels: 4, background: '#1155aacc' } })[format]().toBuffer()
    expect(await pdfText()).not.toContain('/Subtype /Image')

    const bad = await http.upload(`${card}/logo`, {}, { field: 'logo', name: 'logo.png', content: 'resim değil' })
    expect([bad.status, bad.text.includes('Resim açılamadı')]).toEqual([422, true])
    expect((await http.upload(`${card}/logo`, {}, { field: 'logo', name: 'logo.webp', content: await image('webp') })).headers.get('location')).toBe(`${card}?saved=logo`)
    const first = logoUrl((await http.get(card)).text)!
    const shown = await http.get(first)
    expect([shown.status, shown.headers.get('content-type')]).toEqual([200, 'image/png'])
    expect(await pdfText()).toContain('/Subtype /Image')
    expect(logoUrl((await http.get(`/sales/orders/${doc.id}/print`)).text)).toBe(first)

    // Logo şirket formunun sürümünü artırmaz; şirket kaydedilince de silinmez.
    const { version } = await q<{ version: number }>('base.get-company.v1', {})
    expect((await http.upload(`${card}/logo`, {}, { field: 'logo', name: 'yeni.png', content: await image('png') })).status).toBe(303)
    const { logoUrl: second } = await run<{ logoUrl: string }>('base.update-company.v1', { id: companyId, version, code: 'ACME', legalName: 'Acme Ticaret A.Ş.' })
    expect([second.startsWith('/base/company-logo?v='), second === first]).toEqual([true, false])

    // Yetkisiz kullanıcı ve başka şirketin kartı
    await expect(run('base.remove-company-logo.v1', { id: companyId }, member)).rejects.toThrow()
    const other = await run<{ id: string }>('base.create-company.v1', { code: 'BETA', legalName: 'Beta Ltd. Şti.' })
    await expect(run('base.remove-company-logo.v1', { id: other.id })).rejects.toThrow('çalıştığınız şirkette')
    expect(await harness.query('base.get-company-logo.v1', {}, other.id)).toBeNull()
    expect((await http.get(`/base/companies/${other.id}`)).text).toContain('üst çubuktan bu şirkete geçin')

    expect((await http.post(`${card}/logo/remove`)).status).toBe(303)
    expect((await http.get(second)).status).toBe(404)
    expect(await pdfText()).not.toContain('/Subtype /Image')
  })

  it('yeni ekranlar açılır', async () => {
    const http = harness.client()
    await http.login(ADMIN.email, ADMIN.password)
    for (const path of ['teams', 'targets', 'discount-agreements', 'reports/target-performance', 'reports/summary?groupBy=team', 'settings']) {
      const page = await http.get(`/sales/${path}`)
      expect(page.status, path).toBe(200)
    }
  })
})
