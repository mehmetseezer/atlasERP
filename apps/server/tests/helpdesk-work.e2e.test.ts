/** Destek v1.1: bilgi bankası, memnuniyet anketi, bilet birleştirme ve sürenin projeye yazılması (Modül Kitapçığı helpdesk, kural 7-9 ve kabul 5). */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Guclu-Anahtar-12'
interface Doc {
  id: string
  version: number
  number: string
  status: string
}
interface Message {
  body: string
  authorType: string
  isInternal: boolean
}
interface Work {
  mergedInto: { id: string } | null
  merged: Array<{ id: string }>
  mergeTargets: Array<{ id: string }>
  projectsReady: boolean
  projectId: string | null
  entries: Array<{ id: string; hours: string; projectEntryId: string | null }>
  totalHours: string
  surveySentAt: string | null
  score: number | null
  comment: string
}

describe('Destek: bilgi bankası, anket, birleştirme ve süre', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  let agent: string
  let partner: string
  let mailbox: string
  let project: string
  let next = 0

  const run = <T = Doc>(name: string, input: unknown, user = admin) => harness.dispatch<T>(`helpdesk.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user = admin) => harness.query<T>(`helpdesk.${name}.v1`, input, companyId, user)
  const open = (over: Record<string, unknown> = {}, user?: string) => run('create-ticket', { subject: `Talep ${++next}`, channel: 'phone', requesterEmail: 'ali@delta.test', partnerId: partner, ...over }, user)
  const get = (id: string) => ask<Doc>('get-ticket', { id })
  const act = async (name: string, id: string) => run(`${name}-ticket`, { id, version: (await get(id)).version })
  const work = (ticketId: string, user?: string) => ask<Work>('get-ticket-work', { ticketId }, user)
  const messages = (ticketId: string) => ask<Message[]>('list-ticket-messages', { ticketId })
  const receive = (over: Record<string, unknown>) =>
    run<{ outcome: string; ticketId: string | null }>('receive-email', { mailboxId: mailbox, messageId: `<m${++next}@dis>`, fromAddress: 'ali@delta.test', fromName: 'Ali', subject: 'Konu', text: 'Merhaba', ...over })
  const db = <T>(sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare(sql).all(...args) as T[]
    file.close()
    return rows
  }
  const survey = async (sendSurvey: boolean) => {
    const s = await ask<Record<string, unknown>>('get-settings')
    await run('update-settings', { ...s, sendSurvey })
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'hr', 'product', 'sales', 'finance', 'project', 'helpdesk'], env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    admin = db<{ id: string }>('SELECT id FROM base_users WHERE email = ?', ADMIN.email)[0]!.id
    partner = (await harness.dispatch<Doc>('contacts.create-partner.v1', { kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'DE', roles: ['customer'] }, companyId, admin)).id
    const role = await harness.dispatch<Doc>('base.create-role.v1', { name: 'Temsilci', permissions: ['read', 'create', 'update', 'log-time'].map((x) => `helpdesk.ticket.${x}`) }, companyId, admin)
    agent = (await harness.dispatch<Doc>('base.create-user.v1', { name: 'Can', email: 'can@acme.test', password: PASSWORD }, companyId, admin)).id
    await harness.dispatch('base.set-user-roles.v1', { userId: agent, roleIds: [role.id] }, companyId, admin)
    mailbox = (await run('create-mailbox', { address: 'destek@acme.test', displayName: 'Acme Destek', imapHost: 'imap.acme.test', imapPort: 993, imapUser: 'destek', active: true })).id
    project = (await harness.dispatch<Doc>('project.create-project.v1', { code: 'BAKIM', name: 'Delta bakım', partnerId: partner, billingType: 'time_material', managerUserId: admin, privacy: 'company', currencyCode: 'TRY' }, companyId, admin)).id
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 5: projeye bağlı bilete yazılan 2 saat projede helpdesk kaynaklı zaman kaydı olur', async () => {
    const t = await open()
    await run('log-ticket-time', { id: t.id, hours: '0,5' })
    await run('set-ticket-project', { id: t.id, projectId: project })
    const entry = await run<{ id: string; projectEntryId: string }>('log-ticket-time', { id: t.id, hours: '2', description: 'Kurulum' })
    const w = await work(t.id)
    expect(w).toMatchObject({ projectsReady: true, projectId: project, totalHours: '2.5' })
    expect(w.entries.filter((e) => e.projectEntryId)).toHaveLength(1)
    const sheet = await harness.query<Record<string, unknown>>('project.get-timesheet.v1', { id: entry.projectEntryId }, companyId, admin)
    expect(sheet).toMatchObject({ projectId: project, userId: admin, source: 'helpdesk', billable: true, status: 'draft' })
    expect(Number(sheet.hours)).toBe(2)

    // Silinen süre projeden de kalkar; onaya giden kayıt silinemez ve bilette de durur.
    const second = await run<{ id: string; projectEntryId: string }>('log-ticket-time', { id: t.id, hours: '1' })
    await run('delete-ticket-time', { id: t.id, entryId: second.id })
    await expect(harness.query('project.get-timesheet.v1', { id: second.projectEntryId }, companyId, admin)).rejects.toThrow()
    await harness.dispatch('project.submit-timesheet.v1', { id: entry.projectEntryId, version: 1 }, companyId, admin)
    await expect(run('delete-ticket-time', { id: t.id, entryId: entry.id })).rejects.toThrow()
    expect((await work(t.id)).totalHours).toBe('2.5')
    await expect(run('delete-ticket', { id: t.id })).rejects.toThrow()
  })

  it('proje izni olmayan temsilci süreyi yalnızca projesiz bilete yazar', async () => {
    const t = await open({ partnerId: undefined }, agent)
    await run('log-ticket-time', { id: t.id, hours: '1' }, agent)
    expect(await work(t.id, agent)).toMatchObject({ totalHours: '1' })
    await run('set-ticket-project', { id: t.id, projectId: project })
    await expect(run('log-ticket-time', { id: t.id, hours: '1' }, agent)).rejects.toThrow(/project.timesheet.create/)
    expect((await work(t.id)).totalHours).toBe('1')
    await expect(run('log-ticket-time', { id: t.id, hours: '25' })).rejects.toThrow(/Geçersiz girdi/)
    await expect(run('log-ticket-time', { id: t.id, hours: '0' })).rejects.toThrow(/Geçersiz girdi/)
    await expect(run('log-ticket-time', { id: t.id, hours: '1', workDate: '2999-01-01' })).rejects.toThrow(/Geçersiz girdi/)
  })

  it('kural 8: birleşen biletin yazışması ve süresi asıl bilete geçer, sonraki e-posta da oraya gelir', async () => {
    const first = await receive({ messageId: '<asil@dis>', subject: 'Yazıcı bozuk' })
    const second = await receive({ messageId: '<kopya@dis>', subject: 'Yazıcı hâlâ bozuk', text: 'İkinci yazışım' })
    const [target, source] = [first.ticketId!, second.ticketId!]
    await run('log-ticket-time', { id: source, hours: '1' })
    expect((await work(source)).mergeTargets.map((x) => x.id)).toContain(target)
    const before = await get(source)
    expect(await run('merge-ticket', { id: source, version: before.version, targetId: target })).toMatchObject({ id: target })
    expect(await get(source)).toMatchObject({ status: 'cancelled' })
    expect(await work(source)).toMatchObject({ mergedInto: { id: target }, entries: [] })
    expect(await work(target)).toMatchObject({ merged: [{ id: source }], totalHours: '1' })
    expect((await messages(target)).map((m) => m.body)).toEqual(expect.arrayContaining(['Merhaba', 'İkinci yazışım', expect.stringContaining(before.number)]))

    expect(await receive({ inReplyTo: '<kopya@dis>', subject: 'Re: Yazıcı hâlâ bozuk' })).toEqual({ outcome: 'added', ticketId: target })
    expect(await receive({ subject: `Re: Yazıcı [${before.number}]` })).toEqual({ outcome: 'added', ticketId: target })
    await expect(act('reopen', source)).rejects.toThrow()
  })

  it('başka müşterinin, kapalı ya da kendi bileti asıl bilet olamaz', async () => {
    const t = await open()
    const other = await open({ partnerId: undefined, requesterEmail: 'baska@firma.test' })
    const closed = await open()
    await act('cancel', closed.id)
    for (const targetId of [other.id, closed.id, t.id]) await expect(run('merge-ticket', { id: t.id, version: t.version, targetId })).rejects.toThrow(/Geçersiz girdi/)
    expect((await get(t.id)).status).not.toBe('cancelled')
  })

  it('kural 9: anket çözülünce gider, puanlı yanıt bileti açmadan yazılır', async () => {
    const quiet = await open()
    await act('resolve', quiet.id)
    expect((await work(quiet.id)).surveySentAt).toBeNull()

    await survey(true)
    const t = await open({ subject: 'Anketli' })
    await act('resolve', t.id)
    expect((await work(t.id)).surveySentAt).not.toBeNull()
    const sent = (await messages(t.id)).filter((m) => m.authorType === 'system')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toMatch(/çözüldü[\s\S]*1 ile 5/)
    const subject = `Re: Anketli [${t.number}]`
    // Başkasının puanı sayılmaz; aynı carideki kişinin iletisi olağan yazışmadır.
    expect(await receive({ subject, text: '2\nGeç kaldınız\n\n> 1 ile 5 arasında' })).toEqual({ outcome: 'added', ticketId: t.id })
    expect(await work(t.id)).toMatchObject({ score: 2, comment: 'Geç kaldınız' })
    expect((await get(t.id)).status).toBe('resolved')
    await expect(run('record-survey', { id: t.id, score: 5 })).rejects.toThrow(/puan verilmiş/)

    // Puan yerine sorun yazılırsa bilet yeniden açılır.
    const again = await open({ subject: 'Sorun sürüyor' })
    await act('resolve', again.id)
    await receive({ subject: `Re: Sorun sürüyor [${again.number}]`, text: 'Hâlâ çalışmıyor' })
    expect((await get(again.id)).status).not.toBe('resolved')
    expect((await work(again.id)).score).toBeNull()

    const phone = await open({ requesterEmail: undefined })
    await expect(run('record-survey', { id: phone.id, score: 5 })).rejects.toThrow(/çözülmüş/)
    await act('resolve', phone.id)
    await run('record-survey', { id: phone.id, score: 5 })
    const report = await ask<{ total: { sent: number; answered: number; average: string; scores: number[] }; comments: unknown[] }>('report-satisfaction', { group: 'month' })
    expect(report.total).toMatchObject({ sent: 3, answered: 2, average: '3,5', scores: [0, 1, 0, 0, 1] })
    expect(report.comments).toHaveLength(1)
    await survey(false)
  })

  it('bilgi bankası: yayındaki makale bilete önerilir ve yanıtta kullanımı sayılır', async () => {
    const article = await run('create-article', { title: 'Tarayıcı bağlantısı kopuyor', body: 'Kabloyu değiştirin.', isPublic: true })
    const t = await open({ subject: 'Tarayıcının bağlantısı gidiyor' })
    expect(await ask<Doc[]>('suggest-articles', { ticketId: t.id })).toEqual([])
    await run('publish-article', { id: article.id, version: article.version })
    expect((await ask<Doc[]>('suggest-articles', { ticketId: t.id })).map((a) => a.id)).toEqual([article.id])

    const page = await web.get(`/helpdesk/tickets/${t.id}?article=${article.id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Kabloyu değiştirin.')
    expect((await web.post(`/helpdesk/tickets/${t.id}/reply`, { body: 'Kabloyu değiştirin.', articleId: article.id })).status).toBe(303)
    expect(await ask('get-article', { id: article.id })).toMatchObject({ helpfulCount: 1 })
    await act('resolve', t.id)
    const draft = await web.get(`/helpdesk/articles/new?ticket=${t.id}`)
    expect(draft.status).toBe(200)
    expect(draft.text).toContain('Çözüm:')
  })

  it('ekranlar: süre, birleştirme, puan ve rapor', async () => {
    const [a, b] = [await open(), await open()]
    const path = `/helpdesk/tickets/${a.id}`
    expect((await web.post(`${path}/time`, { hours: '1,25', timeDescription: 'Uzak bağlantı', billable: 'true' })).status).toBe(303)
    const bad = await web.post(`${path}/time`, { hours: 'abc' })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('saat olarak girin')
    expect((await web.post(`${path}/project`, { projectId: project })).status).toBe(303)
    expect((await web.get(path)).text).toContain('1,25')
    expect((await web.post(`${path}/merge`, { version: String((await get(a.id)).version), targetId: b.id })).status).toBe(303)
    expect((await web.get(path)).text).toContain('Bu bilet birleştirildi')
    await act('resolve', b.id)
    expect((await web.post(`/helpdesk/tickets/${b.id}/survey`, { score: '4', comment: 'İyi' })).status).toBe(303)
    for (const url of ['/helpdesk/workspace', '/helpdesk/satisfaction?group=assigneeId', '/helpdesk/satisfaction?group=teamId', '/helpdesk/articles', '/helpdesk/settings']) expect((await web.get(url)).status, url).toBe(200)
  })
})
