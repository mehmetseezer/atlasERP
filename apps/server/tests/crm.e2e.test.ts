/**
 * crm modülü (Modül Kitapçığı crm; module builder ile üretildi). Kitapçığın altı kabul kriteri "kabul N" ile
 * işaretlidir; kalanlar kayıp nedeni, bildirim, hatırlatma, geçmiş, özel alan, takvim, rapor ve builder uyumudur.
 */
import { readFileSync } from 'node:fs'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Lead {
  id: string
  version: number
  status: string
  partnerId: string | null
  opportunityId: string | null
}
interface Opportunity {
  id: string
  number: string
  version: number
  status: string
  partnerId: string
  quotationId: string | null
  probability: number | null
  lostReasonId: string | null
  lines: unknown[]
}
interface Quotation {
  id: string
  version: number
  status: string
  customerId: string
  lines: Array<{ qty: string; unitPrice: string }>
}

describe('CRM · adaydan siparişe', () => {
  let harness: HttpHarness
  let client: CookieClient
  let companyId: string
  let variantId: string
  let stageId: string
  let salesReasonId: string
  let partnerId: string
  let taxOfficeId: string

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(`crm.${name}.v1`, input, companyId)
  const ask = <T>(name: string, input: unknown = {}) => harness.query<T>(`crm.${name}.v1`, input, companyId)
  const lineInput = () => [{ variantId, qty: '3', unitPrice: '150' }]
  const opportunity = (over: Record<string, unknown> = {}) =>
    run<Opportunity>('create-opportunity', { name: 'Depo raf sistemi', partnerId, stageId, expectedRevenue: '450', expectedClose: '2026-03-15', lines: lineInput(), ...over })
  const quotation = (id: string) => harness.query<Quotation>('sales.get-quotation.v1', { id }, companyId)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'crm'], env: { ATLAS_MODULE_BUILDER: 'true' } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const taxes = await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean }>>('base.list-taxes.v1', {}, companyId)
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase')!
    const group = await harness.dispatch<{ id: string }>('product.create-tax-group.v1', { code: 'KDV', name: 'KDV', saleTaxIds: [vat.id], purchaseTaxIds: [vat.id] }, companyId)
    const product = await harness.dispatch<{ id: string; version: number; variants: Array<{ id: string }> }>(
      'product.create-product.v1',
      { code: 'RAF', name: 'Raf sistemi', type: 'stockable', uomCode: 'C62', taxGroupId: group.id },
      companyId
    )
    await harness.dispatch('product.change-lifecycle.v1', { id: product.id, version: product.version, to: 'active' }, companyId)
    variantId = product.variants[0]!.id
    await run('load-default-stages', {})
    await run('load-default-lost-reasons', {})
    stageId = (await ask<Array<{ id: string; code: string }>>('list-stages')).find((s) => s.code === '10')!.id
    salesReasonId = (
      await harness.dispatch<{ id: string }>('sales.save-lost-reason.v1', { code: 'FIYAT', name: 'Fiyat', isActive: true }, companyId)
    ).id
    taxOfficeId = (await harness.query<Array<{ id: string }>>('base.list-tax-offices.v1', {}, companyId))[0]!.id
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('kabul 2: aday potansiyel cariye ve fırsata dönüşür; aşama seçilmeden fırsat açılmaz', async () => {
    let lead = await run<Lead>('create-lead', { title: 'Raf talebi', companyName: 'Delta Gıda', email: 'bilgi@delta.test', consentMarketing: false })
    lead = await run('contact-lead', { id: lead.id, version: lead.version })
    const base = { title: 'Raf talebi', companyName: 'Delta Gıda', email: 'bilgi@delta.test', consentMarketing: false, taxNumber: '1234567808', taxOfficeId }
    // Cari kuralı contacts'ındır; hata adayın alan adıyla söylenir. Boş vergi no potansiyel müşteride kabul edilir (ADR-0084).
    lead = await run('update-lead', { id: lead.id, version: lead.version, ...base, taxNumber: '1234567809' })
    await expect(run('qualify-lead', { id: lead.id, version: lead.version })).rejects.toThrow(/Vergi no: /)
    lead = await run('update-lead', { id: lead.id, version: lead.version, ...base })
    lead = await run('qualify-lead', { id: lead.id, version: lead.version })
    expect(lead).toMatchObject({ status: 'qualified', opportunityId: null })
    partnerId = lead.partnerId!
    const partner = await harness.query<{ name: string; roles: string[] }>('contacts.get-partner.v1', { id: partnerId }, companyId)
    expect(partner.name).toBe('Delta Gıda')
    expect(partner.roles).toEqual(['prospect'])

    await expect(run('convert-lead', { id: lead.id, version: lead.version })).rejects.toThrow(/Önce şu alanları doldurup kaydedin: Fırsat aşaması/)
    // Nitelikli aday başlangıç durumunda değildir ama düzenlenebilir; silinemez.
    lead = await run('update-lead', {
      id: lead.id, version: lead.version, ...base, partnerId, stageId,
    })
    await expect(run('delete-lead', { id: lead.id })).rejects.toThrow(/Yalnızca "Yeni"/)
    lead = await run('convert-lead', { id: lead.id, version: lead.version })
    expect(lead.status).toBe('converted')
    // Aday satırsızdır; açılan fırsat boş satırla gelir.
    expect(await ask<Opportunity>('get-opportunity', { id: lead.opportunityId })).toMatchObject({ status: 'open', partnerId, lines: [] })
    await expect(
      run('update-lead', { id: lead.id, version: lead.version, title: 'x', companyName: 'x', consentMarketing: false })
    ).rejects.toThrow(/"Dönüştürüldü" durumundaki kayıt değiştirilemez/)
  })

  it('carisi seçilmiş aday için yeni cari açılmaz', async () => {
    let lead = await run<Lead>('create-lead', { title: 'İkinci talep', companyName: 'Delta Gıda', consentMarketing: false, partnerId })
    lead = await run('contact-lead', { id: lead.id, version: lead.version })
    expect(await run<Lead>('qualify-lead', { id: lead.id, version: lead.version })).toMatchObject({ status: 'qualified', partnerId })
  })

  it('kabul 2 ve 3: teklif siparişe dönünce fırsat kazanılır; sipariş onaylanınca cari müşteri olur', async () => {
    let opp = await opportunity()
    opp = await run('quote-opportunity', { id: opp.id, version: opp.version })
    expect(opp.status).toBe('quoted')
    const quote = await quotation(opp.quotationId!)
    expect(quote).toMatchObject({ customerId: partnerId, status: 'draft' })
    expect(quote.lines).toHaveLength(1)
    const sent = await harness.dispatch<Quotation>('sales.send-quotation.v1', { id: quote.id, version: quote.version }, companyId)
    const { orderId } = await harness.dispatch<{ orderId: string }>('sales.confirm-quotation.v1', { id: sent.id, version: sent.version }, companyId)
    await harness.drainOutbox()
    expect((await ask<Opportunity>('get-opportunity', { id: opp.id })).status).toBe('won')

    const roles = async () => (await harness.query<{ roles: string[] }>('contacts.get-partner.v1', { id: partnerId }, companyId)).roles
    expect(await roles()).toEqual(['prospect'])
    await harness.dispatch('sales.confirm-order.v1', { id: orderId, version: 1 }, companyId)
    await harness.drainOutbox()
    expect(await roles()).toEqual(['customer'])
  })

  it('kabul 3: fırsat ancak bütün teklifleri kaybedilince kaybedilir; neden satıştan gelir', async () => {
    const plain = await opportunity()
    await expect(run('lose-opportunity', { id: plain.id, version: plain.version })).rejects.toThrow(/Kayıp nedeni/)

    let opp = await opportunity()
    opp = await run('quote-opportunity', { id: opp.id, version: opp.version })
    const first = opp.quotationId!
    opp = await run('quote-opportunity', { id: opp.id, version: opp.version })
    expect(opp).toMatchObject({ status: 'quoted' })
    expect(opp.quotationId).not.toBe(first)
    const lose = async (id: string) => {
      const quote = await quotation(id)
      await harness.dispatch('sales.mark-quotation-lost.v1', { id, version: quote.version, reasonId: salesReasonId, note: 'Rakip daha ucuz' }, companyId)
      await harness.drainOutbox()
      return ask<Opportunity>('get-opportunity', { id: opp.id })
    }
    expect((await lose(first)).status).toBe('quoted')
    const lost = await lose(opp.quotationId!)
    const reason = (await ask<Array<{ id: string; code: string }>>('list-lost-reasons')).find((r) => r.code === 'FIYAT')!
    expect(lost).toMatchObject({ status: 'lost', lostReasonId: reason.id, lostNote: 'Rakip daha ucuz' })
    // Geçmişte olay da görünür.
    const history = await ask<Array<{ title: string; by: string | null }>>('get-opportunity-timeline', { id: opp.id })
    expect(history.map((h) => h.title)).toEqual(['Olayla güncellendi', 'Teklif hazırla', 'Teklif hazırla', 'Kayıt açıldı'])
  })

  it('kabul 1: var olan carinin e-postasıyla açılan aday uyarı verir ve cariye bağlanır', async () => {
    const saved = await client.post('/crm/leads', { title: 'Yeni raf', companyName: 'Delta', email: 'BILGI@delta.test', phone: '0532 111 22 33' })
    expect(saved.status).toBe(303)
    const path = saved.headers.get('location')!
    const screen = await client.get(path)
    expect(screen.text).toContain('Bu aday daha önce kaydedilmiş olabilir')
    expect(screen.text).toContain('Delta Gıda')
    expect(screen.text).toContain('aynı e-posta')
    const id = /leads\/([^/?]+)/.exec(path)![1]!
    expect((await client.post(`/crm/leads/${id}/link-partner`, { partnerId })).status).toBe(303)
    expect(await ask<Lead>('get-lead', { id })).toMatchObject({ partnerId })
    expect((await client.get(`/crm/leads/${id}`)).text).not.toContain('Bu cariye bağla')

    // Telefon yazımı farklı olsa da aynı numara eşleşir.
    const other = await run<Lead>('create-lead', { title: 'Başka', companyName: 'Omega', phone: '+90 532 111 22 33', consentMarketing: false })
    const found = await ask<{ matches: Array<{ type: string; id: string; reasons: string[] }>; hidden: number }>('find-lead-duplicates', { id: other.id })
    expect(found).toMatchObject({ matches: [{ type: 'lead', id, reasons: ['telefon'] }], hidden: 0 })
  })

  it('kabul 4: hunide zorunlu alanı eksik aşamaya taşınan kart reddedilir ve eksik alan söylenir', async () => {
    const stages = await ask<Array<{ id: string; code: string }>>('list-stages')
    const quoted = stages.find((s) => s.code === '30')!.id
    const opp = await run<Opportunity>('create-opportunity', { name: 'Eksik fırsat', partnerId, stageId, lines: [] })
    expect(opp.probability).toBe(10)
    const board = await client.get('/crm/opportunities/board')
    expect(board.status).toBe(200)
    expect(board.text).toContain('Eksik fırsat')
    expect(board.text).toContain('/crm/opportunities/:id/move')
    const move = (to: string) => client.post(`/crm/opportunities/${opp.id}/move`, { stageId: to }, { accept: 'application/json' })
    const refused = await move(quoted)
    expect(refused.status).toBe(422)
    expect(JSON.parse(refused.text)).toMatchObject({
      error: { message: '"Teklif verildi" için önce şu alanları doldurun: Beklenen gelir, Beklenen kapanış.', fields: { expectedRevenue: expect.any(String), expectedClose: expect.any(String) } },
    })
    await run('update-opportunity', { id: opp.id, version: opp.version, name: 'Eksik fırsat', partnerId, stageId, probability: 10, expectedRevenue: '1000', expectedClose: '2026-04-01', lines: [] })
    expect((await move(quoted)).status).toBe(200)
    // Elle değiştirilmemiş olasılık yeni aşamadan gelir.
    expect(await ask('get-opportunity', { id: opp.id })).toMatchObject({ stageId: quoted, probability: 60, weightedRevenue: '600' })
    expect((await move('00000000-0000-4000-8000-000000000000')).status).toBe(422)
  })

  it('kabul 5: huni raporundaki ağırlıklı gelir açık fırsatların gelir × olasılık toplamıdır', async () => {
    await opportunity({ name: 'Küsuratlı', expectedRevenue: '333.33', probability: 35 })
    const open = (await ask<Array<{ status: string; expectedRevenue: string | null; probability: number | null }>>('list-opportunities')).filter((o) => ['open', 'quoted'].includes(o.status))
    // Yüz binde birlik tam sayılarla: kayan nokta kullanılmaz.
    const expected = open.reduce((sum, o) => sum + Math.round(Number(o.expectedRevenue ?? 0) * 100) * (o.probability ?? 0), 0)
    const report = await ask<{ total: { count: number; totals: Record<string, string> } }>('run-opportunity-report', { report: 'pipeline' })
    expect(report.total.count).toBe(open.length)
    expect(Math.round(Number(report.total.totals.weightedRevenue) * 10_000)).toBe(expected)
  })

  it('kabul 6: "kendi kayıtları" kuralındaki kullanıcı başkasının fırsatını listede, panoda ve adresle göremez', async () => {
    const seller = { name: 'Zeynep Demir', email: 'satis@acme.test', password: 'Muhasebe-Parola-1' }
    const permissions = ['read', 'create', 'update', 'quote', 'report', 'export'].map((x) => `crm.opportunity.${x}`)
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Satışçı', permissions: [...permissions, 'crm.lead.read', 'crm.lead.create', 'crm.stage.read', 'contacts.partner.read'] }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', seller, companyId)
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    const other = await opportunity({ name: 'Başkasının fırsatı', ownerId: (await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId)).find((u) => u.id !== user.id)!.id })
    const own = await opportunity({ name: 'Satışçının fırsatı', ownerId: user.id })
    const mine = harness.client()
    await mine.login(seller.email, seller.password)
    await mine.get('/')
    for (const path of ['/crm/opportunities', '/crm/opportunities/board', '/crm/opportunities/export']) {
      const screen = await mine.get(path)
      expect(screen.status, path).toBe(200)
      expect(screen.text, path).toContain('Satışçının fırsatı')
      expect(screen.text, path).not.toContain('Başkasının fırsatı')
    }
    expect((await mine.get(`/crm/opportunities/${own.id}`)).status).toBe(200)
    expect((await mine.get(`/crm/opportunities/${other.id}`)).status).toBe(404)
    expect((await mine.post(`/crm/opportunities/${other.id}/move`, { stageId }, { accept: 'application/json' })).status).not.toBe(200)
    expect((await client.get(`/crm/opportunities/${other.id}`)).status).toBe(200)
    // Boş bırakılan sahip, açan kullanıcı olur; başkasına vermek ayrı izindir.
    const created = await harness.dispatch<{ ownerId: string }>('crm.create-opportunity.v1', { name: 'Yeni', partnerId, stageId, lines: [] }, companyId, user.id)
    expect(created.ownerId).toBe(user.id)
    // Göremediği eşleşen aday yalnızca sayı olarak bildirilir.
    await run('create-lead', { title: 'Gizli', companyName: 'Sigma', email: 'a@sigma.test', consentMarketing: false, ownerId: other.id && (await ask<{ ownerId: string }>('get-opportunity', { id: other.id })).ownerId })
    const lead = await harness.dispatch<Lead>('crm.create-lead.v1', { title: 'Yeni', companyName: 'Sigma', email: 'a@sigma.test', consentMarketing: false }, companyId, user.id)
    expect(await harness.query('crm.find-lead-duplicates.v1', { id: lead.id }, companyId, user.id)).toEqual({ matches: [], hidden: 1 })

    // Bildirim: atanan kullanıcıya; sahip değişince eski ve yeni sahibe.
    const inbox = () => {
      const db = new Database(harness.dbFile, { readonly: true })
      const rows = db.prepare("SELECT title FROM core_notifications WHERE user_id = ? AND kind LIKE 'crm.%' ORDER BY rowid").all(user.id) as Array<{ title: string }>
      db.close()
      return rows.map((r) => r.title)
    }
    expect(inbox()).toEqual(['Size yeni fırsat atandı'])
    const detail = await ask<Opportunity & { ownerId: string }>('get-opportunity', { id: own.id })
    await run('update-opportunity', { id: own.id, version: detail.version, name: 'Satışçının fırsatı', partnerId, stageId, expectedRevenue: '450', expectedClose: '2026-03-15', lines: lineInput(), ownerId: (await ask<{ ownerId: string }>('get-opportunity', { id: other.id })).ownerId })
    expect(inbox()).toEqual(['Size yeni fırsat atandı', 'Fırsatın sahibi değişti'])
  })

  it('aktivite takvimde görünür; günü gelen aktivite ve kapanışı geçen fırsat hatırlatılır', async () => {
    const [user] = await harness.query<Array<{ id: string }>>('base.list-users.v1', {}, companyId)
    const day = (offset: number) => new Date(Date.now() + 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10)
    await run('create-activity', { kind: 'meeting', subject: 'Bugünkü toplantı', dueOn: day(0), ownerId: user!.id })
    await opportunity({ name: 'Kapanışı geçen', expectedClose: day(-1), ownerId: user!.id })
    const calendar = await client.get('/crm/activities/calendar')
    expect(calendar.status).toBe(200)
    expect(calendar.text).toContain('Bugünkü toplantı')
    expect((await client.get('/crm/activities/calendar?month=2026-03')).text).toContain('Mart 2026')
    const titles = () => {
      const db = new Database(harness.dbFile, { readonly: true })
      const rows = db.prepare("SELECT title, body FROM core_notifications WHERE kind IN ('crm.activity-due', 'crm.opportunity-overdue') ORDER BY title").all()
      db.close()
      return rows
    }
    for (const name of ['crm.activity-reminders', 'crm.opportunity-reminders']) await harness.runSchedule(name)
    await harness.drainJobs()
    expect(titles()).toEqual([
      { title: 'Bugünkü aktiviteniz', body: expect.stringContaining('Bugünkü toplantı') },
      { title: 'Fırsatın kapanış tarihi geçti', body: expect.stringContaining('Kapanışı geçen') },
    ])
  })

  it('CRM olayları yayımlanır', async () => {
    const db = new Database(harness.dbFile, { readonly: true })
    const names = (db.prepare("SELECT DISTINCT event_name AS name FROM core_outbox WHERE event_name LIKE 'crm.%' ORDER BY event_name").all() as Array<{ name: string }>).map((r) => r.name)
    db.close()
    expect(names).toEqual(['crm.lead-converted.v1', 'crm.lead-created.v1', 'crm.opportunity-lost.v1', 'crm.opportunity-stage-changed.v1', 'crm.opportunity-won.v1'])
  })

  it('aktiviteler fırsatın, fırsatlar carinin ekranında görünür', async () => {
    const opp = await opportunity({ name: 'Panel denemesi' })
    await run('create-activity', { kind: 'call', subject: 'Fiyat görüşmesi', dueOn: '2026-03-01', opportunityId: opp.id, durationMin: 20 })
    const screen = (await client.get(`/crm/opportunities/${opp.id}`)).text
    expect(screen).toContain('data-testid="relationship"')
    expect(screen).toContain('Fiyat görüşmesi')
    expect((await client.get(`/contacts/partners/${partnerId}`)).text).toContain('Panel denemesi')
  })

  it('liste sunucuda süzülür; elenen aday dönüştürülmüş görünmez; verilmeyen "etkin" açık sayılır', async () => {
    const lead = await run<{ id: string; number: string; version: number }>('create-lead', { title: 'Izgara deneme', companyName: 'Işık Ltd' })
    const found = (await client.get(`/crm/leads?qf=companyName&q=${encodeURIComponent('ışık')}`)).text
    expect(found).toContain(lead.number)
    expect((await client.get('/crm/leads?qf=companyName&q=Ltd')).text).toContain('Filtreye uyan kayıt yok.')
    const reason = await run<{ id: string; isActive: boolean }>('create-lost-reason', { code: 'DENEME', name: 'Deneme' })
    expect(reason.isActive).toBe(true)
    const steps = async () => [...(await client.get(`/crm/leads/${lead.id}`)).text.matchAll(/class="ax-step( ax-step--\w+)?"[\s\S]*?ax-step__text">\s*<span>([^<]+)/g)].map((m) => `${m[2]!.trim()}${m[1] ?? ''}`)
    expect(await steps()).toEqual(['Yeni ax-step--current', 'Görüşüldü', 'Nitelikli', 'Dönüştürüldü'])
    await run('update-lead', { id: lead.id, version: lead.version, title: 'Izgara deneme', companyName: 'Işık Ltd', disqualifyReason: 'Bütçe yok' })
    const { version } = await ask<{ version: number }>('get-lead', { id: lead.id })
    await run('disqualify-lead', { id: lead.id, version })
    expect(await steps()).toEqual(['Yeni ax-step--done', 'Elendi ax-step--current'])
  })

  it('raporlar, CSV ve pano açılır', async () => {
    const report = await client.get('/crm/opportunities/reports/pipeline?group=stageId')
    expect(report.status).toBe(200)
    expect(report.text).toContain('İlk görüşme')
    for (const path of ['/crm/opportunities/reports/lost', '/crm/leads/reports/sources', '/crm/activities/reports/summary', '/crm/opportunities', '/crm/leads'])
      expect((await client.get(path)).status, path).toBe(200)
    const board = await client.get('/crm/pages/overview')
    expect(board.status).toBe(200)
    expect(board.text.includes('Panel denemesi')).toBe(true)
  })

  // Her önizleme bütün modüllerin sözleşmesini okur; süre modül sayısıyla uzar.
  it('kayıtlar builder ile hâlâ düzenlenebilir: tanımlar koddan ayrılmamış', async () => {
    const definitions = new URL('../../../addons/crm/builder/', import.meta.url)
    for (const name of ['source', 'lost-reason', 'stage', 'campaign', 'opportunity', 'lead', 'activity']) {
      const editor = await client.get(`/_dev/builder/modules/crm/entities/${name}`)
      expect(editor.status, name).toBe(200)
      const payload = readFileSync(new URL(`${name}.json`, definitions), 'utf8')
      const preview = await client.post('/_dev/builder/preview', { kind: 'entity', module: 'crm', mode: 'update', payload }, { accept: 'application/json' })
      expect((JSON.parse(preview.text) as { files?: unknown[]; error?: string }).files ?? preview.text, name).toEqual([])
    }
  }, 30_000)
})
