/** CRM'in günlük işi: takip listesi, görüşme kaydı, tek adımda dönüşüm, nedeniyle kapatma, aday aktarma, hatırlatma (ADR-0084). */
import Database from 'better-sqlite3'
import { localDate } from '@atlas/sdk'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const PASSWORD = 'Guclu-Anahtar-12'
interface Lead { id: string; number: string; version: number; status: string; ownerId: string | null; partnerId: string | null; opportunityId: string | null; score: number | null; disqualifyReason: string; companyName: string }
interface Opportunity { id: string; version: number; status: string; partnerId: string; quotationId: string | null; ownerId: string | null; lostReasonId: string | null; lostNote: string; expectedRevenue: string | null }
interface FollowUp { type: string; id: string; reason: string; days: number; phone: string; lastNote: string; activity: { id: string; dueTime: string } | null; quotationId: string | null }
interface Activity { id: string; version: number; status: string; subject: string; result: string; outcome: string; dueOn: string; dueTime: string; opportunityId: string | null; ownerId: string | null }
const today = localDate(new Date())
const shift = (by: number) => new Date(Date.parse(today) + by * 86_400_000).toISOString().slice(0, 10)

describe('CRM · günlük iş', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  let seller: string
  let sellerWeb: CookieClient
  let variantId: string
  let stages: Array<{ id: string; code: string }>

  const cmd = <T>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`${name}.v1`, input, companyId, user)
  const run = <T>(name: string, input: unknown, user?: string) => cmd<T>(`crm.${name}`, input, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`crm.${name}.v1`, input, companyId, user)
  const list = (user?: string, scope = 'mine') => ask<FollowUp[]>('get-follow-ups', { scope }, user)
  const reasonOf = async (id: string, scope = 'all') => (await list(admin, scope)).find((f) => f.id === id)?.reason
  const lead = (companyName: string, over: Record<string, unknown> = {}) => run<Lead>('create-lead', { title: `${companyName} talebi`, companyName, phone: '0212 555 10 10', consentMarketing: false, ownerId: admin, ...over })
  const db = <T>(work: (d: Database.Database) => T): T => {
    const d = new Database(harness.dbFile)
    try {
      return work(d)
    } finally {
      d.close()
    }
  }
  /** Kaydı ve bağlı aktivitelerini geçmişe taşır */
  const age = (table: 'crm_leads' | 'crm_opportunities' | 'crm_activities', id: string, days: number) => {
    const at = new Date(Date.now() - days * 86_400_000).toISOString()
    db((d) => d.prepare(`UPDATE ${table} SET created_at = ?, updated_at = ? WHERE id = ?`).run(at, at, id))
  }
  const inbox = (kind: string, user = admin) => db((d) => d.prepare('SELECT title, body FROM core_notifications WHERE user_id = ? AND kind = ? ORDER BY rowid').all(user, kind) as Array<{ title: string; body: string }>)
  const stage = (code: string) => stages.find((s) => s.code === code)!.id

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'crm'] })
    ;({ companyId, userId: admin } = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: 'admin@acme.test', password: PASSWORD } }))
    const taxes = await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean }>>('base.list-taxes.v1', {}, companyId)
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase')!
    const group = await cmd<{ id: string }>('product.create-tax-group', { code: 'KDV', name: 'KDV', saleTaxIds: [vat.id], purchaseTaxIds: [vat.id] })
    const product = await cmd<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product', { code: 'RAF', name: 'Raf sistemi', type: 'stockable', uomCode: 'C62', taxGroupId: group.id })
    await cmd('product.change-lifecycle', { id: product.id, version: product.version, to: 'active' })
    variantId = product.variants[0]!.id
    for (const x of ['stages', 'lost-reasons', 'sources']) await run(`load-default-${x}`, {})
    stages = await ask('list-stages')
    const role = await cmd<{ id: string }>('base.create-role', { name: 'Satışçı', permissions: ['crm.workspace.read', 'crm.lead.read', 'crm.lead.import', 'crm.activity.read', 'crm.activity.create', 'crm.activity.complete', 'crm.opportunity.read'] })
    seller = (await cmd<{ id: string }>('base.create-user', { name: 'Zeynep Demir', email: 'satis@acme.test', password: PASSWORD })).id
    await cmd('base.set-user-roles', { userId: seller, roleIds: [role.id] })
    await cmd('sales.create-team', { code: 'IST', name: 'İstanbul', active: true, leaderId: seller, lines: [{ userId: admin }, { userId: seller }] })
    web = harness.client()
    await web.login('admin@acme.test', PASSWORD)
    await web.get('/')
    sellerWeb = harness.client()
    await sellerWeb.login('satis@acme.test', PASSWORD)
    await sellerWeb.get('/')
  }, 120_000)
  afterAll(async () => {
    await harness?.close()
  })

  it('takip listesi: yeni, geciken, sessiz ve plansız kayıtlar nedeniyle görünür; kapanan kayıt görünmez', async () => {
    const fresh = await lead('Yeni Ltd')
    const slow = await lead('Bekleyen Ltd')
    age('crm_leads', slow.id, 3)
    const planned = await lead('Planlı Ltd')
    await run('create-activity', { kind: 'call', subject: 'Haftaya ara', dueOn: shift(5), ownerId: admin, leadId: planned.id })
    const late = await lead('Geciken Ltd')
    await run('create-activity', { kind: 'call', subject: 'Geri ara', dueOn: shift(-2), dueTime: '10:30', ownerId: admin, leadId: late.id })
    const closed = await lead('Elenen Ltd')
    await run('create-activity', { kind: 'call', subject: 'Boşa arama', dueOn: today, ownerId: admin, leadId: closed.id })
    await run('reject-lead', { id: closed.id, version: closed.version, reason: 'Bütçe yok' })
    await run('create-activity', { kind: 'task', subject: 'Katalog bastır', dueOn: today, ownerId: admin })

    const rows = await list(admin)
    const row = (id: string) => rows.find((f) => f.id === id)
    expect(row(fresh.id)).toMatchObject({ reason: 'newLead', days: 0, phone: '0212 555 10 10' })
    expect(row(slow.id)).toMatchObject({ reason: 'lateLead', days: 3 })
    expect(row(planned.id)).toBeUndefined()
    expect(row(late.id)).toMatchObject({ reason: 'overdue', days: 2, activity: { dueTime: '10:30' } })
    expect(row(closed.id)).toBeUndefined()
    expect(rows.filter((f) => f.type === 'task').map((f) => f.reason)).toEqual(['today'])
    expect(rows[0]!.id).toBe(late.id)

    for (const path of ['/crm/workspace', '/crm/follow-ups', '/crm/follow-ups?scope=all']) {
      const screen = await web.get(path)
      expect(screen.status, path).toBe(200)
      expect(screen.text, path).toContain('Geciken Ltd')
      expect(screen.text, path).toContain('href="tel:02125551010"')
      expect(screen.text, path).not.toContain('Boşa arama')
    }
  })

  it('görüşme kaydı: sonucu yazar, yeni adayı ilerletir, sonraki adımı planlar', async () => {
    const l = await lead('Görüşme Ltd')
    const page = await web.get(`/crm/follow-ups/log?leadId=${l.id}&back=record`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Görüşme Ltd')
    const send = (over: Record<string, string>) => web.post('/crm/follow-ups/log', { leadId: l.id, back: 'record', kind: 'call', result: 'reached', outcome: '', nextKind: 'meeting', ...over })
    // Görüşüldüyse ne konuşulduğu yazılır; geçmişe iş planlanmaz; hata hiçbir kayıt bırakmaz.
    expect((await send({})).status).toBe(422)
    expect((await send({ outcome: 'Konuştuk', nextDueOn: shift(-1) })).status).toBe(422)
    expect((await send({ outcome: 'Konuştuk', nextSubject: 'Tarihsiz plan' })).status).toBe(422)
    expect((await ask<{ history: unknown[] }>('get-relationship', { leadId: l.id })).history).toEqual([])

    const saved = await send({ outcome: 'Numune istedi', nextDueOn: shift(3), nextDueTime: '14:00' })
    expect(saved.status).toBe(303)
    expect(saved.headers.get('location')).toBe(`/crm/leads/${l.id}?saved=1`)
    expect((await ask<Lead>('get-lead', { id: l.id })).status).toBe('contacted')
    const r = await ask<{ planned: Activity[]; history: Activity[] }>('get-relationship', { leadId: l.id })
    expect(r.history).toMatchObject([{ status: 'done', result: 'reached', outcome: 'Numune istedi' }])
    expect(r.planned).toMatchObject([{ dueOn: shift(3), dueTime: '14:00', subject: 'Toplantı: Görüşme Ltd' }])
    expect(await reasonOf(l.id)).toBeUndefined()
    const screen = (await web.get(`/crm/leads/${l.id}`)).text
    expect(screen).toContain('Numune istedi')
    expect(screen).toContain('Toplantı: Görüşme Ltd')
    expect((await ask<Array<{ title: string }>>('get-lead-timeline', { id: l.id })).map((x) => x.title)).toEqual(['Görüşme kaydedildi', 'Kayıt açıldı'])
  })

  it('ulaşılamayan arama adayı ilerletmez; planlı iş kapanır ve ikinci kez yazılamaz', async () => {
    const l = await lead('Meşgul Ltd')
    const call = await run<Activity>('create-activity', { kind: 'call', subject: 'İlk arama', dueOn: today, ownerId: admin, leadId: l.id })
    await run('log-contact', { activityId: call.id, kind: 'call', result: 'no_answer', next: { kind: 'call', dueOn: shift(1) } })
    expect((await ask<Lead>('get-lead', { id: l.id })).status).toBe('new')
    expect(await ask<Activity>('get-activity', { id: call.id })).toMatchObject({ status: 'done', result: 'no_answer', outcome: 'Ulaşılamadı' })
    await expect(run('log-contact', { activityId: call.id, kind: 'call', result: 'reached', outcome: 'x' })).rejects.toThrow(/zaten yazılmış/)
  })

  it('sessizlik: ulaşılamayan arama sessizliği bozmaz, görüşme bozar', async () => {
    const l = await lead('Sessiz Ltd')
    const first = await run<{ activity: Activity }>('log-contact', { leadId: l.id, kind: 'call', result: 'reached', outcome: 'İlk görüşme' })
    age('crm_leads', l.id, 40)
    age('crm_activities', first.activity.id, 20)
    db((d) => d.prepare('UPDATE crm_activities SET due_on = ? WHERE id = ?').run(shift(-20), first.activity.id))
    await run('log-contact', { leadId: l.id, kind: 'call', result: 'no_answer' })
    expect((await list(admin)).find((f) => f.id === l.id)).toMatchObject({ reason: 'silent', days: 20, lastNote: 'İlk görüşme' })
    // Biten görev görüşme değildir.
    const task = await run<Activity>('create-activity', { kind: 'task', subject: 'Katalog gönder', dueOn: today, ownerId: admin, leadId: l.id })
    expect((await web.get(`/crm/follow-ups/log?activityId=${task.id}`)).text).not.toContain('Görüşebildiniz mi?')
    await run('log-contact', { activityId: task.id, kind: 'task', result: 'reached' })
    expect(await reasonOf(l.id)).toBe('silent')
    await run('log-contact', { leadId: l.id, kind: 'call', result: 'reached', outcome: 'Yeniden' })
    expect(await reasonOf(l.id)).toBe('noNextStep')
  })

  it('sahipsiz adayı görüşen üstlenir; satışçı başkasının kaydına sonuç yazamaz', async () => {
    const free = await lead('Sahipsiz Ltd', { ownerId: undefined })
    // Ekip lideri üyesinin kayıtlarını görür; ekip dışındakini göremez.
    const outsider = (await cmd<{ id: string }>('base.create-user', { name: 'Dışarıdan Biri', email: 'dis@acme.test', password: PASSWORD })).id
    const hiddenLead = await lead('Gizli Ltd', { ownerId: outsider })
    await expect(run('log-contact', { leadId: hiddenLead.id, kind: 'call', result: 'reached', outcome: 'x' }, seller)).rejects.toThrow(/Aday bulunamadı/)
    expect((await list(seller, 'all')).some((f) => f.id === hiddenLead.id)).toBe(false)
    await run('log-contact', { leadId: free.id, kind: 'call', result: 'reached', outcome: 'Tanıştık' }, seller)
    // "Görüşüldü" izni yoksa durum değişmez, kayıt yine üstlenilir.
    expect(await ask<Lead>('get-lead', { id: free.id })).toMatchObject({ ownerId: seller, status: 'new' })
    expect((await sellerWeb.get('/crm/workspace')).status).toBe(200)
  })

  it('adaydan teklife: vergi no olmadan cari, kişi, fırsat ve teklif tek adımda açılır; sipariş onayında vergi bilgisi istenir', async () => {
    const l = await lead('Yıldız Ofis', { contactName: 'Ece Kaya', email: 'ece@yildiz.test' })
    await run('create-activity', { kind: 'call', subject: 'Ölçü al', dueOn: shift(4), ownerId: admin, leadId: l.id })
    const screen = await web.get(`/crm/leads/${l.id}/to-opportunity`)
    expect(screen.status).toBe(200)
    expect(screen.text).toContain('Fırsat aç ve teklif hazırla')
    const post = (over: Record<string, string>) => web.post(`/crm/leads/${l.id}/to-opportunity`, { version: String(l.version), name: 'Ofis rafları', companyName: 'Yıldız Ofis', stageId: stage('10'), intent: 'quote', ...over })
    // Satırsız teklif reddedilir ve hiçbir kayıt kalmaz.
    expect((await post({})).status).toBe(422)
    expect(await ask<Lead>('get-lead', { id: l.id })).toMatchObject({ status: 'new', partnerId: null })
    const saved = await post({ expectedRevenue: '450', lineCount: '1', l0_variantId: variantId, l0_qty: '3', l0_unitPrice: '150' })
    expect(saved.status).toBe(303)
    expect(saved.headers.get('location')).toMatch(/^\/sales\/quotations\//)

    const done = await ask<Lead>('get-lead', { id: l.id })
    expect(done.status).toBe('converted')
    const opp = await ask<Opportunity>('get-opportunity', { id: done.opportunityId })
    expect(opp).toMatchObject({ status: 'quoted', ownerId: admin, partnerId: done.partnerId, expectedRevenue: '450' })
    const partner = await harness.query<{ roles: string[]; people: Array<{ name: string; isPrimary: boolean }> }>('contacts.get-partner.v1', { id: opp.partnerId }, companyId)
    expect(partner.roles).toEqual(['prospect'])
    expect(partner.people).toMatchObject([{ name: 'Ece Kaya', isPrimary: true }])
    // Planlı iş fırsatla sürer; aday fırsatın sayfasından açılır.
    expect((await ask<{ planned: Activity[]; lead: { id: string } }>('get-relationship', { opportunityId: opp.id }))).toMatchObject({ planned: [{ subject: 'Ölçü al' }], lead: { id: l.id } })
    expect((await web.get(`/crm/opportunities/${opp.id}`)).text).toContain(l.number)
    expect((await web.get(`/crm/leads/${l.id}/to-opportunity`)).status).toBe(303)

    const quote = await harness.query<{ id: string; version: number }>('sales.get-quotation.v1', { id: opp.quotationId }, companyId)
    const sent = await cmd<{ id: string; version: number }>('sales.send-quotation', { id: quote.id, version: quote.version })
    const { orderId } = await cmd<{ orderId: string }>('sales.confirm-quotation', { id: sent.id, version: sent.version })
    await expect(cmd('sales.confirm-order', { id: orderId, version: 1 })).rejects.toThrow(/vergi bilgisi eksik/)
  })

  it('kayıtlı cari seçilirse ikinci kart açılmaz; aşamanın istediği alan eksikse dönüşüm geri alınır', async () => {
    const first = await lead('Kartal Yapı')
    const opp = await run<Opportunity>('convert-lead-to-opportunity', { id: first.id, version: first.version, name: 'İlk iş', stageId: stage('10'), lines: [] })
    const second = await lead('Kartal Yapı A.Ş.')
    expect((await web.get(`/crm/leads/${second.id}/to-opportunity`)).text).toContain('Bu şirket cari olarak kayıtlı olabilir')
    const convert = (over: Record<string, unknown>) => run<Opportunity>('convert-lead-to-opportunity', { id: second.id, version: second.version, name: 'İkinci iş', partnerId: opp.partnerId, lines: [], ...over })
    await expect(convert({ stageId: stage('30') })).rejects.toThrow()
    expect((await ask<Lead>('get-lead', { id: second.id })).status).toBe('new')
    expect((await convert({ stageId: stage('10') })).partnerId).toBe(opp.partnerId)
  })

  it('kapatma nedeniyle yapılır; açık teklif uyarılır; neden boşsa kapanmaz', async () => {
    const l = await lead('Kayıp Ltd')
    const opp = await run<Opportunity>('convert-lead-to-opportunity', { id: l.id, version: l.version, name: 'Kaybedilecek', stageId: stage('10'), lines: [{ variantId, qty: '1', unitPrice: '100' }], quote: true })
    const page = (await web.get(`/crm/opportunities/${opp.id}/close`)).text
    expect(page).toContain('Bu fırsatın sonuçlanmamış teklifi var')
    expect((await web.post(`/crm/opportunities/${opp.id}/close`, { version: String(opp.version), lostReasonId: '', lostNote: '' })).status).toBe(422)
    const reason = (await ask<Array<{ id: string }>>('list-lost-reasons'))[0]!.id
    expect((await web.post(`/crm/opportunities/${opp.id}/close`, { version: String(opp.version), lostReasonId: reason, lostNote: 'Rakip ucuz' })).status).toBe(303)
    expect(await ask<Opportunity>('get-opportunity', { id: opp.id })).toMatchObject({ status: 'lost', lostReasonId: reason, lostNote: 'Rakip ucuz' })

    const bad = await lead('Uygunsuz Ltd')
    expect((await web.post(`/crm/leads/${bad.id}/close`, { version: String(bad.version), reason: '' })).status).toBe(422)
    expect((await web.post(`/crm/leads/${bad.id}/close`, { version: String(bad.version), reason: 'Yalnızca katalog istedi' })).status).toBe(303)
    expect(await ask<Lead>('get-lead', { id: bad.id })).toMatchObject({ status: 'disqualified', disqualifyReason: 'Yalnızca katalog istedi' })
  })

  it('aday aktarma: sorun varken hiçbiri açılmaz; kayıtlılar atlanır; ekip sırayla paylaşır ve tek bildirim alır', async () => {
    const head = 'Şirket\tKişi\tTelefon\tE-posta\tKaynak\tPazarlama rızası'
    const count = async () => (await ask<Lead[]>('list-leads')).length
    const before = await count()
    const broken = [head, 'Alfa Tekstil\tAli\t\t\tFuar\tevet', 'Beta Gıda\tBuse\t0216 1\tbozuk\tUzay\t']
    const preview = await ask<{ problemCount: number; rows: Array<{ problem: string }> }>('preview-lead-import', { content: broken.join('\n'), owner: 'me' })
    expect(preview.problemCount).toBe(2)
    expect(preview.rows.map((r) => r.problem)).toEqual([expect.stringContaining('telefon ya da e-posta gerekli'), expect.stringMatching(/e-posta okunamadı.*kaynak kayıtlı değil: Uzay/)])
    await expect(run('import-leads', { content: broken.join('\n'), owner: 'me' })).rejects.toThrow(/2 satırda sorun/)
    expect(await count()).toBe(before)

    const team = (await ask<Array<{ value: string; label: string }>>('list-lead-import-teams'))[0]!
    expect(team.label).toContain('2 kişi')
    const rows = ['Alfa Tekstil\tAli\t0216 700 10 01\t\tFuar\tevet', 'Beta Gıda\tBuse\t0216 700 10 02\t\t\t', 'Gama Yapı\tCan\t0216 700 10 03\t\t\t', 'Delta Oto\tDuru\t0216 700 10 04\t\t\t', 'GÖRÜŞME LTD\t\t0216 700 10 05\t\t\t', 'Alfa Tekstil A.Ş.\t\t\talfa@b.test\t\t']
    const file = { field: 'file', name: 'adaylar.csv', content: [head, ...rows].join('\n').replaceAll('\t', ';') }
    const checked = await web.upload('/crm/lead-import', { intent: 'preview', content: '', owner: 'team', teamId: team.value, title: 'Fuar listesi' }, file)
    expect(checked.status).toBe(200)
    expect(checked.text).toContain('4 adayı aktar')
    expect(checked.text).toContain('2 satır kayıtlı görünüyor ve atlanacak.')
    const done = await web.post('/crm/lead-import', { intent: 'import', content: [head, ...rows].join('\n'), owner: 'team', teamId: team.value, title: 'Fuar listesi' })
    expect(done.headers.get('location')).toBe('/crm/lead-import?imported=4&skipped=2')
    const added = (await ask<Array<Lead & { title: string; consentMarketing: boolean }>>('list-leads')).filter((l) => l.title === 'Fuar listesi')
    expect(added).toHaveLength(4)
    expect(added.filter((l) => l.ownerId === seller)).toHaveLength(2)
    expect(added.filter((l) => l.consentMarketing).map((l) => l.companyName)).toEqual(['Alfa Tekstil'])
    expect(inbox('crm.leads-imported', seller)).toEqual([{ title: 'Size yeni adaylar verildi', body: '2 aday listeden aktarıldı' }])
    expect(inbox('crm.lead-assigned', seller)).toEqual([])
  })

  it('sabah hatırlatması: sessizlik süresi dolan gün ve arama süresi aşılan gün bir kez gider', async () => {
    const slow = await lead('Aranmayan Ltd')
    age('crm_leads', slow.id, 2)
    const older = await lead('Çoktan Aranmayan Ltd')
    age('crm_leads', older.id, 9)
    const quiet = await run<Opportunity>('create-opportunity', { name: 'Ses çıkmayan', partnerId: (await ask<Opportunity[]>('list-opportunities'))[0]!.partnerId, stageId: stage('10'), ownerId: admin, lines: [] })
    age('crm_opportunities', quiet.id, 14)
    await harness.runSchedule('crm.follow-up-reminders')
    await harness.drainJobs()
    expect(inbox('crm.lead-uncalled').map((n) => n.body)).toEqual([expect.stringContaining('Aranmayan Ltd')])
    expect(inbox('crm.lead-uncalled')[0]!.body).not.toContain('Çoktan')
    expect(inbox('crm.follow-up-silent').map((n) => n.body)).toEqual([expect.stringContaining('Ses çıkmayan')])
  })

  it('ayarlar: süreler değişir, "sonraki adım" kuralı kapatılır', async () => {
    const l = await lead('Kural Ltd')
    await run('log-contact', { leadId: l.id, kind: 'call', result: 'reached', outcome: 'Tamam' })
    expect(await reasonOf(l.id)).toBe('noNextStep')
    const current = await ask<{ version: number }>('get-settings')
    await run('update-settings', { version: current.version, hotLeadScore: 50, silentDays: 7, leadResponseDays: 1, nextStepRule: false })
    expect(await reasonOf(l.id)).toBeUndefined()
  })
})
