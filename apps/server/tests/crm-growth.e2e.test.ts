/** crm modülü: satış ekibi görünürlüğü, kurallı aday puanlama, dışarıya açık web formu, aylık satış tahmini, teklif revizyonu. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const MONTH = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7)
const next = (month: string, by: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7)

interface Lead {
  id: string
  version: number
  title: string
  companyName: string
  email: string
  phone: string
  industry: string | null
  score: number | null
  ownerId: string | null
  sourceId: string | null
  message: string
  consentMarketing: boolean
}
interface Form {
  id: string
  version: number
  token: string
  submissionCount: number
}
interface Cell {
  count: number
  pipeline: string
  weighted: string
  won: string
  forecast: string
  target: string | null
}
interface Forecast {
  rows: Array<{ key: string; label: string | null; total: Cell }>
  total: { months: Cell[]; total: Cell }
  left: { overdue: number; undated: number; incomplete: number }
}

describe('CRM · ekip, puanlama, web formu, tahmin', () => {
  let harness: HttpHarness
  let companyId: string
  let partnerId: string
  let variantId: string
  let stageId: string
  let sourceId: string
  let leader: string
  let member: string
  let outsider: string
  let teamId: string

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name.includes('.') ? name : `crm.${name}.v1`, input, companyId, as)
  const ask = <T>(name: string, input: unknown = {}, as?: string) => harness.query<T>(name.includes('.') ? name : `crm.${name}.v1`, input, companyId, as)
  const lead = (over: Record<string, unknown> = {}, as?: string) => run<Lead>('create-lead', { title: 'Talep', companyName: 'Delta', ...over }, as)
  const opportunity = (over: Record<string, unknown> = {}, as?: string) =>
    run<{ id: string; version: number; quotationId: string | null }>('create-opportunity', { name: 'Raf', partnerId, stageId, expectedRevenue: '1000', probability: 40, expectedClose: `${next(MONTH, 1)}-10`, lines: [], ...over }, as)
  const forecast = (over: Record<string, unknown> = {}, as?: string) => ask<Forecast>('report-sales-forecast', { from: MONTH, months: 3, group: 'total', ...over }, as)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'crm'], env: { PUBLIC_LINK_RATE_LIMIT_PER_MINUTE: '8' } })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    const p = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', { code: 'RAF', name: 'Raf', type: 'stockable', uomCode: 'C62' })
    await run('product.change-lifecycle.v1', { id: p.id, version: p.version, to: 'active' })
    variantId = p.variants[0]!.id
    partnerId = (
      await run<{ id: string }>('contacts.create-partner.v1', { kind: 'company', name: 'Export GmbH', countryCode: 'DE', foreignTaxId: 'DE123456789', roles: ['customer'] })
    ).id
    await run('load-default-stages', {})
    stageId = (await ask<Array<{ id: string; code: string }>>('list-stages')).find((s) => s.code === '10')!.id
    sourceId = (await run<{ id: string }>('create-source', { code: 'WEB2', name: 'Web sitesi', kind: 'web' })).id
    const permissions = ['lead', 'opportunity', 'activity'].flatMap((r) => ['read', 'create', 'update'].map((a) => `crm.${r}.${a}`))
    const role = await run<{ id: string }>('base.create-role.v1', {
      name: 'Satış temsilcisi',
      permissions: [...permissions, 'crm.activity.complete', 'crm.opportunity.report', 'crm.stage.read', 'contacts.partner.read', 'sales.target.read', 'base.user.read'],
    })
    const user = async (name: string, email: string) =>
      (await run<{ id: string }>('base.create-user.v1', { name, email, password: 'Katalog-Sifre-26X', roleIds: [role.id] })).id
    leader = await user('Ekip Lideri', 'lider@acme.test')
    member = await user('Ekip Üyesi', 'uye@acme.test')
    outsider = await user('Başka Temsilci', 'baska@acme.test')
    teamId = (await run<{ id: string }>('sales.create-team.v1', { code: 'IST', name: 'İstanbul', leaderId: leader, active: true, lines: [{ userId: member }] })).id
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('ekip lideri üyelerinin aday ve fırsatlarını görür, kaydı üyesine verebilir; ekip dışındaki göremez', async () => {
    const own = await lead({ companyName: 'Üyenin adayı' }, member)
    expect(own.ownerId).toBe(member)
    expect(await ask<Lead>('get-lead', { id: own.id }, leader)).toMatchObject({ id: own.id })
    await expect(ask('get-lead', { id: own.id }, outsider)).rejects.toThrow('bulunamadı')
    expect(await lead({ ownerId: member }, leader)).toMatchObject({ ownerId: member })
    await expect(lead({ ownerId: outsider }, leader)).rejects.toThrow()
    const deal = await opportunity({}, member)
    const list = async (as: string) => (await ask<Array<{ id: string }>>('list-opportunities', {}, as)).map((o) => o.id)
    expect(await list(leader)).toContain(deal.id)
    expect(await list(outsider)).not.toContain(deal.id)
  })

  it('puan kurallarla hesaplanır; aday, aktivite ve kural değişince güncellenir, eşiği geçince sahibine bildirilir', async () => {
    // Kural yokken elle girilen puan kalır.
    expect((await lead({ score: 7 })).score).toBe(7)
    const rule = (name: string, criterion: string, points: number, over: Record<string, unknown>) => run<{ id: string; version: number }>('create-scoring-rule', { name, criterion, points, active: true, ...over })
    await rule('Web sitesinden', 'source', 30, { sourceId })
    await rule('Gıda sektörü', 'industry', 10, { industry: 'food' })
    const activity = await rule('Görüşme yapıldı', 'activity', 20, { minActivities: 1 })
    const made = await lead({ sourceId, industry: 'food', score: 999, ownerId: member })
    expect(made.score).toBe(40)
    const call = await run<{ id: string; version: number }>('create-activity', { kind: 'call', subject: 'İlk arama', dueOn: `${MONTH}-01`, leadId: made.id, outcome: 'Olumlu' })
    expect((await ask<Lead>('get-lead', { id: made.id })).score).toBe(40)
    await run('complete-activity', { id: call.id, version: call.version })
    const hot = await ask<{ hot: boolean; automatic: boolean; parts: Array<{ points: number }> }>('get-lead-score', { id: made.id })
    expect(hot).toMatchObject({ hot: true, automatic: true })
    expect(hot.parts.map((x) => x.points).sort()).toEqual([10, 20, 30])
    // Puan güncellemesi sürümü artırmaz: açık form kaydedilebilir.
    expect((await ask<Lead>('get-lead', { id: made.id })).version).toBe(made.version)
    await run('update-scoring-rule', { id: activity.id, version: activity.version, name: 'Görüşme yapıldı', criterion: 'activity', minActivities: 1, points: 5, active: true })
    expect((await ask<Lead>('get-lead', { id: made.id })).score).toBe(45)
    await expect(run('create-scoring-rule', { name: 'Eksik', criterion: 'source', points: 1, active: true })).rejects.toThrow()
  })

  it('web formu oturumsuz açılır ve aday oluşturur; eksik onay, tuzak alan, tekrar ve kapalı form aday açmaz', async () => {
    const input = { name: 'Teklif isteği', active: true, title: 'Teklif isteyin', phoneField: 'required', askIndustry: true, askCompanySize: false, privacyText: 'Aydınlatma metni.', askConsent: true, sourceId, ownerId: member }
    const form = await run<Form>('create-web-form', input)
    const path = `/crm/forms/${form.token}`
    const visitor = harness.client()
    const page = await visitor.get(path)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Teklif isteyin')
    expect(page.text).not.toContain('Şirket büyüklüğü')
    // Başka sitede çerçevede açılabilir; uygulamanın öbür sayfaları açılamaz.
    expect(page.headers.get('x-frame-options')).toBeNull()
    expect(page.headers.get('content-security-policy')).toContain('frame-ancestors *')
    expect((await visitor.get('/')).headers.get('content-security-policy')).toContain("frame-ancestors 'none'")

    const leads = async () => (await ask<Lead[]>('list-leads')).filter((l) => l.email === 'ayse@omega.test')
    // Anahtarsız (CSRF'siz) gönderim: başka sitedeki sade HTML form
    const post = (body: Record<string, string>, to = path) =>
      harness.client().request('POST', to, { body: new URLSearchParams(body).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    const filled = { contactName: 'Ayşe Yılmaz', companyName: 'Omega A.Ş.', email: 'ayse@omega.test', phone: '0212 000 00 00', industry: 'food', companySize: 'large', message: 'Fiyat almak istiyorum' }
    const missing = await post(filled)
    expect(missing.status).toBe(422)
    expect(missing.text).toContain('Fiyat almak istiyorum')
    expect((await post({ ...filled, privacyRead: 'true', phone: '' })).status).toBe(422)
    expect((await post({ ...filled, privacyRead: 'true', website: 'http://spam.test' })).status).toBe(200)
    expect(await leads()).toHaveLength(0)

    expect((await post({ ...filled, privacyRead: 'true', consentMarketing: 'true' })).text).toContain('Teşekkür ederiz')
    await post({ ...filled, privacyRead: 'true', consentMarketing: 'true' })
    const [made, ...rest] = await leads()
    expect(rest).toEqual([])
    expect(made).toMatchObject({ title: 'Teklif isteği: Omega A.Ş.', ownerId: member, sourceId, industry: 'food', companySize: null, consentMarketing: true, message: filled.message, score: 40 })
    expect((await ask<Form>('get-web-form', { id: form.id })).submissionCount).toBe(1)

    const renewed = await run<Form>('renew-web-form-link', { id: form.id })
    expect((await visitor.get(path)).status).toBe(404)
    expect((await visitor.get(`/crm/forms/${renewed.token}`)).status).toBe(200)
    await run('update-web-form', { id: form.id, version: renewed.version, ...input, active: false })
    expect((await visitor.get(`/crm/forms/${renewed.token}`)).status).toBe(404)
    // Gönderim komutu oturum açmış kullanıcıya kapalıdır.
    await expect(run('submit-web-form', { formId: form.id, contactName: 'X', email: 'x@y.test', privacyRead: true }, member)).rejects.toThrow()
    // Aynı adresten art arda gönderim sınırlanır.
    const statuses: number[] = []
    for (let i = 0; i < 9; i++) statuses.push((await post(filled, `/crm/forms/${renewed.token}`)).status)
    expect(statuses).toContain(429)
  })

  it('satış tahmini aylara, ekiplere ve sahiplere dağılır; hedef ve kazanılanla birlikte', async () => {
    const before = await forecast()
    const deal = await opportunity({ expectedRevenue: '2000', probability: 50 }, member)
    await opportunity({ expectedClose: `${next(MONTH, -2)}-10` })
    await run('sales.create-target.v1', { scope: 'team', teamId, year: Number(MONTH.slice(0, 4)), annualRevenue: '120000', lines: [] })
    const after = await forecast()
    const added = (pick: (f: Forecast) => string) => Number(pick(after)) - Number(pick(before))
    expect(added((f) => f.total.months[1]!.weighted)).toBe(1000)
    expect(added((f) => f.total.months[1]!.pipeline)).toBe(2000)
    expect(after.total.months[0]!.target).toBe('10000.00')
    expect(after.left.overdue - before.left.overdue).toBe(1)

    await run('win-opportunity', { id: deal.id, version: deal.version })
    const won = await forecast({ group: 'team' })
    expect(won.total.months[0]!.won).toBe('2000.00')
    expect(won.rows.find((r) => r.key === teamId)).toMatchObject({ label: 'İstanbul', total: { won: '2000.00' } })
    // Ekip dışındaki temsilci ekibin tutarını da hedefini de görmez.
    const other = await forecast({ group: 'team' }, outsider)
    expect(other.rows.some((r) => r.key === teamId)).toBe(false)
    expect(other.total.total.target).toBeNull()
  })

  it('teklif revize edilince fırsat yeni sürüme bağlanır', async () => {
    let deal = await opportunity({ lines: [{ variantId, qty: '1', unitPrice: '100' }] })
    deal = await run('quote-opportunity', { id: deal.id, version: deal.version })
    const quotation = await ask<{ id: string; version: number }>('sales.get-quotation.v1', { id: deal.quotationId })
    const sent = await run<{ id: string; version: number }>('sales.send-quotation.v1', { id: quotation.id, version: quotation.version })
    const revised = await run<{ id: string }>('sales.revise-quotation.v1', { id: sent.id, version: sent.version })
    await harness.drainOutbox()
    expect((await ask<{ quotationId: string }>('get-opportunity', { id: deal.id })).quotationId).toBe(revised.id)
  })

  it('yeni ekranlar açılır', async () => {
    const http = harness.client()
    await http.login(ADMIN.email, ADMIN.password)
    const [form] = await ask<Form[]>('list-web-forms')
    const [first] = await ask<Lead[]>('list-leads')
    for (const path of ['scoring-rules', 'web-forms', `web-forms/${form!.id}`, 'web-forms/new', 'settings', 'leads', 'leads/new', `leads/${first!.id}`, 'opportunities/reports/forecast', 'opportunities/reports/forecast?group=team&months=12', 'opportunities/reports/forecast?group=owner', 'opportunities/reports/forecast/export?group=owner', 'workspace']) {
      const page = await http.get(`/crm/${path}`)
      expect(page.status, path).toBe(200)
    }
  })
})
