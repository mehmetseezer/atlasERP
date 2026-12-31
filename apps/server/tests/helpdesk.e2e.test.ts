/** helpdesk modülü (Modül Kitapçığı helpdesk, MVP). "kabul N" işaretli; kabul 5 (project zaman kaydı) kitapçıkta v1.1'dedir. */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const PASSWORD = 'Guclu-Anahtar-12'
interface Doc {
  id: string
  version: number
}
interface Ticket extends Doc {
  number: string
  subject: string
  status: string
  priority: string
  partnerId: string | null
  assigneeId: string | null
  teamId: string | null
  relatedTicketId: string | null
}
interface Message {
  id: string
  body: string
  authorType: string
  isInternal: boolean
  delivery: string
  deliveryError: string
}
interface Sla {
  policyName: string
  firstResponseDue: string | null
  firstRespondedAt: string | null
  firstResponseBreached: boolean
  resolutionDue: string | null
  resolvedAt: string | null
  paused: boolean
}
type Mail = Record<string, unknown>
const DAY = 86_400_000

describe('Destek', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let partner: string
  let mailbox: string
  let team: string
  /** Lale ekip lideri, Can ve Ece üye, Oya ekip dışı temsilci */
  const users: Record<string, string> = {}
  let next = 0

  const run = <T = Ticket>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`helpdesk.${name}.v1`, input, companyId, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`helpdesk.${name}.v1`, input, companyId, user)
  const db = <T>(sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare(sql).all(...args) as T[]
    file.close()
    return rows
  }
  const write = (sql: string, ...args: unknown[]) => {
    const file = new Database(harness.dbFile)
    file.prepare(sql).run(...args)
    file.close()
  }
  /** Saati ileri almak yerine kayıttaki zaman geri çekilir */
  const setClock = (ticketId: string, values: Record<string, string | null>) =>
    write(`UPDATE helpdesk_ticket_clocks SET ${Object.keys(values).map((k) => `${k} = ?`).join(', ')} WHERE ticket_id = ?`, ...Object.values(values), ticketId)
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
  const notices = (user: string, kind: string) => db<{ link: string }>('SELECT link FROM core_notifications WHERE user_id = ? AND kind = ?', user, kind)
  const open = (over: Record<string, unknown> = {}, user?: string) => run('create-ticket', { subject: `Talep ${++next}`, channel: 'phone', requesterName: 'Ayşe Kaya', requesterEmail: `kisi${next}@musteri.test`, ...over }, user)
  const get = (id: string, user?: string) => ask<Ticket>('get-ticket', { id }, user)
  const act = async (name: string, id: string, user?: string) => run(`${name}-ticket`, { id, version: (await get(id)).version }, user)
  const messages = (ticketId: string) => ask<Message[]>('list-ticket-messages', { ticketId })
  const sla = async (ticketId: string) => (await ask<Sla[]>('list-ticket-slas', { ticketId }))[0]!
  const receive = (over: Mail) => run<{ outcome: string; ticketId: string | null }>('receive-email', { mailboxId: mailbox, messageId: `<m${++next}@dis>`, fromAddress: 'ali@delta.test', fromName: 'Ali', subject: 'Yazıcı çalışmıyor', text: 'Merhaba', ...over })
  const account = async (name: string, permissions: string[]) => {
    const email = `${name}@acme.test`
    const role = await harness.dispatch<Doc>('base.create-role.v1', { name: `Rol ${name}`, permissions }, companyId)
    const user = await harness.dispatch<Doc>('base.create-user.v1', { name, email, password: PASSWORD }, companyId)
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    users[name] = user.id
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'hr', 'helpdesk'], env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` } })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
    ).companyId
    partner = (await harness.dispatch<Doc>('contacts.create-partner.v1', { kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'DE', roles: ['customer'] }, companyId)).id
    await harness.dispatch('contacts.save-partner-person.v1', { partnerId: partner, name: 'Ali Demir', email: 'ali@delta.test' }, companyId)
    const agent = ['workspace.read', 'macro.read', ...['read', 'create', 'update', 'take', 'wait', 'resume', 'resolve', 'reopen', 'reply'].map((x) => `ticket.${x}`)].map((x) => `helpdesk.${x}`)
    await account('lale', [...agent, 'helpdesk.ticket.assign', 'helpdesk.ticket.close'])
    for (const name of ['can', 'ece', 'oya']) await account(name, agent)
    team = (await run('create-team', { name: 'Teknik', leadUserId: users.lale, assignment: 'round_robin', workStart: '09:00', workEnd: '18:00', active: true })).id
    for (const name of ['can', 'ece']) await run('create-team-member', { teamId: team, userId: users[name], takesTickets: true })
    mailbox = (await run('create-mailbox', { address: 'destek@acme.test', displayName: 'Acme Destek', imapHost: 'imap.acme.test', imapPort: 993, imapUser: 'destek', active: true })).id
    const policy = { aroundTheClock: false, pauseOnPending: true, active: true }
    await run('create-sla-policy', { ...policy, code: 'GENEL', name: 'Genel', firstResponseMinutes: 240, resolutionMinutes: 960 })
    await run('create-sla-policy', { ...policy, code: 'ACIL', name: 'Acil', priority: 'urgent', firstResponseMinutes: 60, resolutionMinutes: 240, aroundTheClock: true })
    web = harness.client()
    await web.login(ADMIN.email, ADMIN.password)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 1: cuma 17.30da açılan bilette 4 mesai saati pazartesi 12.30da dolar', async () => {
    const t = await open({ priority: 'urgent' })
    expect((await sla(t.id)).policyName).toBe('Acil')
    setClock(t.id, { started_at: '2026-03-06T14:30:00.000Z' })
    // Öncelik değişince politika yeniden seçilir, hedef açılıştan hesaplanır.
    await run('update-ticket', { id: t.id, version: t.version, subject: t.subject, channel: 'phone', priority: 'low' })
    expect(await sla(t.id)).toMatchObject({ policyName: 'Genel', firstResponseDue: '2026-03-09T09:30:00.000Z' })
  })

  it('kabul 2: müşteri beklenirken geçen süre çözüm hedefinden düşülür', async () => {
    const t = await open({ priority: 'urgent' })
    const before = Date.parse((await sla(t.id)).resolutionDue!)
    await run('reply-ticket', { id: t.id, body: 'Seri numarası nedir?', status: 'pending_customer' })
    expect(await get(t.id)).toMatchObject({ status: 'pending_customer' })
    expect((await sla(t.id)).paused).toBe(true)
    setClock(t.id, { paused_at: ago(2 * 3_600_000) })
    await act('resume', t.id)
    const after = await sla(t.id)
    expect(after.paused).toBe(false)
    expect(Math.abs(Date.parse(after.resolutionDue!) - before - 2 * 3_600_000)).toBeLessThan(5000)
  })

  it('kabul 3: iç not ilk yanıt sayılmaz ve e-postayla gitmez, müşteriye yanıt sayılır', async () => {
    const t = await open()
    await run('reply-ticket', { id: t.id, body: 'Parça bekleniyor', internal: true })
    expect((await sla(t.id)).firstRespondedAt).toBeNull()
    await run('reply-ticket', { id: t.id, body: 'İnceliyoruz' })
    expect((await sla(t.id)).firstRespondedAt).not.toBeNull()
    expect((await messages(t.id)).map((m) => [m.isInternal, m.delivery === 'none'])).toEqual([[true, true], [false, false]])
  })

  it('kabul 4: tanınan kişinin e-postası cariye bilet açar, yanıtı aynı bilete yazılır', async () => {
    const first = await receive({ messageId: '<ilk@delta>', attachments: ['foto.jpg'] })
    expect(first.outcome).toBe('created')
    const t = await get(first.ticketId!)
    expect(t).toMatchObject({ partnerId: partner, status: 'new', subject: 'Yazıcı çalışmıyor' })
    // Aynı ileti ikinci kez işlenmez
    expect((await receive({ messageId: '<ilk@delta>' })).outcome).toBe('ignored')

    await run('reply-ticket', { id: t.id, body: 'Bakıyoruz', status: 'pending_customer' })
    const sent = db<{ email_message_id: string }>("SELECT email_message_id FROM helpdesk_messages WHERE ticket_id = ? AND author_type = 'agent'", t.id)[0]!.email_message_id
    // Arka plan işçisi e-posta kapalı olduğu için iletiyi başarısız işaretler; giden iletinin kendisi sınanır.
    await harness.drainJobs()
    write("UPDATE helpdesk_messages SET delivery = 'queued' WHERE ticket_id = ? AND author_type = 'agent'", t.id)
    const outgoing = await ask<Mail>('get-outgoing-email', { messageId: (await messages(t.id)).at(-1)!.id })
    expect(outgoing).toMatchObject({ to: 'ali@delta.test', subject: `Re: Yazıcı çalışmıyor [${t.number}]`, replyTo: 'destek@acme.test', messageId: sent, inReplyTo: '<ilk@delta>' })
    expect(await receive({ inReplyTo: sent, subject: 'başka başlık' })).toEqual({ outcome: 'added', ticketId: t.id })
    expect((await get(t.id)).status).toBe('new')
    expect(await receive({ subject: `YNT: konu [${t.number}]` })).toEqual({ outcome: 'added', ticketId: t.id })
    expect(await receive({ subject: 'Re: Yazıcı çalışmıyor' })).toEqual({ outcome: 'added', ticketId: t.id })
    // Numarayı bilen yabancı bilete yazamaz
    expect((await receive({ fromAddress: 'yabanci@dis.test', subject: `Re: konu [${t.number}]` })).outcome).toBe('created')
  })

  it('otomatik yanıt ve kendi adresimiz bilet açmaz; tanınmayan kişi carisiz bilet açar', async () => {
    expect((await receive({ automatic: true, subject: 'Ofis dışında' })).outcome).toBe('ignored')
    expect((await receive({ fromAddress: 'destek@acme.test' })).outcome).toBe('ignored')
    const { ticketId } = await receive({ fromAddress: 'yeni@dis.test', subject: 'Bilgi' })
    expect((await get(ticketId!)).partnerId).toBeNull()
    // Aynı adres iki caride kayıtlıysa cari tahmin edilmez
    for (const name of ['Bir', 'İki']) {
      const p = await harness.dispatch<Doc>('contacts.create-partner.v1', { kind: 'company', name, countryCode: 'DE', roles: ['customer'] }, companyId)
      await harness.dispatch('contacts.save-partner-person.v1', { partnerId: p.id, name: 'Ortak', email: 'ortak@dis.test' }, companyId)
    }
    expect((await get((await receive({ fromAddress: 'ortak@dis.test' })).ticketId!)).partnerId).toBeNull()
  })

  it('sırayla atama; başkasına verme izin ister; ekip üyesi bir kez eklenir', async () => {
    const got = [await open({ teamId: team }), await open({ teamId: team }), await open({ teamId: team })].map((t) => t.assigneeId)
    expect(got).toEqual([users.can, users.ece, users.can])
    const t = await open({ teamId: team, assigneeId: users.can })
    expect(t.status).toBe('open')
    const change = { id: t.id, version: t.version, subject: t.subject, channel: 'phone', teamId: team, assigneeId: users.ece }
    await expect(run('update-ticket', change, users.can)).rejects.toThrow()
    expect((await run('update-ticket', change, users.lale)).assigneeId).toBe(users.ece)
    await expect(run('create-team-member', { teamId: team, userId: users.can })).rejects.toThrow()
  })

  it('görünürlük: ekip dışı temsilci ekibin biletini ve yazışmasını göremez', async () => {
    const t = await open({ teamId: team })
    await expect(get(t.id, users.oya)).rejects.toThrow()
    await expect(ask('list-ticket-messages', { ticketId: t.id }, users.oya)).rejects.toThrow()
    await expect(run('reply-ticket', { id: t.id, body: 'x' }, users.oya)).rejects.toThrow()
    expect((await ask<Array<{ ticketId: string }>>('list-ticket-slas', {}, users.oya)).some((x) => x.ticketId === t.id)).toBe(false)
    expect((await get(t.id, users.lale)).id).toBe(t.id)
    const mine = await open({}, users.oya)
    expect((await get(mine.id, users.oya)).id).toBe(mine.id)
  })

  it('SLA denetimi: aşım lidere bir kez bildirilir ve geri alınmaz', async () => {
    const t = await open({ teamId: team, assigneeId: users.can })
    setClock(t.id, { first_response_warn_at: ago(7_200_000), first_response_due: ago(3_600_000) })
    await harness.runSchedule('helpdesk.sweep')
    await harness.drainJobs()
    await run('run-sweep', {})
    expect(notices(users.lale!, 'helpdesk.sla-breached').filter((n) => n.link.endsWith(t.id))).toHaveLength(1)
    await run('reply-ticket', { id: t.id, body: 'Geç oldu' }, users.can)
    expect((await sla(t.id)).firstResponseBreached).toBe(true)
    const events = db<{ payload: string }>("SELECT payload FROM core_outbox WHERE event_name = 'helpdesk.sla-breached.v1'").map((e) => JSON.parse(e.payload) as { ticketId: string })
    expect(events.filter((e) => e.ticketId === t.id)).toHaveLength(1)
  })

  it('SLA hedefi ileri kayınca yeni hedefin %80 uyarısı ayrıca verilir', async () => {
    const t = await open({ teamId: team, assigneeId: users.can, priority: 'urgent' })
    const warnings = () => notices(users.lale!, 'helpdesk.sla-warning').filter((n) => n.link.endsWith(t.id))
    setClock(t.id, { first_response_warn_at: ago(60_000), first_response_due: ago(-3_600_000) })
    await run('run-sweep', {})
    await run('run-sweep', {})
    expect(warnings()).toHaveLength(1)
    const { subject, requesterName, requesterEmail, version } = await ask<Ticket & Record<string, string>>('get-ticket', { id: t.id })
    await run('update-ticket', { id: t.id, version, subject, channel: 'phone', requesterName, requesterEmail, teamId: team, assigneeId: users.can, priority: 'normal' })
    setClock(t.id, { first_response_warn_at: ago(60_000), first_response_due: ago(-3_600_000) })
    await run('run-sweep', {})
    expect(warnings()).toHaveLength(2)
  })

  it('çözülen bilet yanıtla açılır; süresi geçince ya da kapalıyken bağlı yeni bilet açılır; kendiliğinden kapanır', async () => {
    const { ticketId } = await receive({ messageId: '<cozum@delta>', subject: 'Fatura' })
    const id = ticketId!
    const again = (over: Mail = {}) => receive({ inReplyTo: '<cozum@delta>', subject: 'Re: Fatura', ...over })
    await run('reply-ticket', { id, body: 'Tamam', status: 'resolved' })
    expect(await again()).toEqual({ outcome: 'added', ticketId: id })
    expect((await sla(id)).resolvedAt).toBeNull()
    await run('reply-ticket', { id, body: 'Tamam', status: 'resolved' })
    setClock(id, { resolved_at: ago(400 * DAY) })
    const late = await again()
    expect(late.outcome).toBe('created')
    expect(await get(late.ticketId!)).toMatchObject({ relatedTicketId: id, partnerId: partner })
    await run('run-sweep', {})
    expect((await get(id)).status).toBe('closed')
    expect((await again()).outcome).toBe('created')
    await expect(run('reply-ticket', { id, body: 'x' })).rejects.toThrow()
    await run('reply-ticket', { id, body: 'not', internal: true })
  })

  it('gönderilemeyen yanıt nedeniyle görünür ve yeniden gönderilebilir', async () => {
    const t = await open({}, users.can)
    await run('reply-ticket', { id: t.id, body: 'Merhaba' }, users.can)
    await harness.drainJobs()
    const [m] = await messages(t.id)
    expect(m).toMatchObject({ delivery: 'failed' })
    expect(m!.deliveryError).toContain('ATLAS_MAIL_TRANSPORT')
    expect(notices(users.can!, 'helpdesk.reply-failed').filter((n) => n.link.endsWith(t.id))).toHaveLength(1)
    expect(await run<Message>('resend-message', { messageId: m!.id }, users.can)).toMatchObject({ delivery: 'queued', deliveryError: '' })
  })

  it('posta kutusu: parola şifreli saklanır, okuma hatası adreste görünür', async () => {
    const status = async () => (await ask<Array<{ mailboxId: string; hasPassword: boolean; lastError: string }>>('list-mailbox-statuses')).find((x) => x.mailboxId === mailbox)!
    expect((await status()).hasPassword).toBe(false)
    await harness.runSchedule('helpdesk.fetch-mail')
    await harness.drainJobs()
    expect((await status()).lastError).toBe('Parola girilmemiş.')
    const page = await web.get(`/helpdesk/mailboxes/${mailbox}`)
    expect(page.text).toContain('Parola bekleniyor')
    const { version } = await ask<Doc>('get-mailbox', { id: mailbox })
    const saved = await web.post(`/helpdesk/mailboxes/${mailbox}`, { version: String(version), address: 'destek@acme.test', displayName: 'Acme Destek', imapHost: 'imap.acme.test', imapPort: '993', imapUser: 'destek', active: 'true', password: 'Kutu-Parolasi-9' })
    expect(saved.status).toBe(303)
    expect((await status()).hasPassword).toBe(true)
    expect((await web.get(`/helpdesk/mailboxes/${mailbox}`)).text).not.toContain('Kutu-Parolasi-9')
    const file = new Database(harness.dbFile, { readonly: true })
    const dump = file.serialize().toString('latin1')
    file.close()
    expect(dump.includes('Kutu-Parolasi-9')).toBe(false)
  })

  it('hazır iş rolleri kurulu modüllere göre bir kez açılır ve ekranda modül adları görünür', async () => {
    expect((await web.get('/base/roles')).text).toContain('Hazır rolleri ekle')
    const added = await harness.dispatch<string[]>('base.add-business-roles.v1', {}, companyId)
    expect(added).toEqual(expect.arrayContaining(['Destek temsilcisi', 'İK uzmanı']))
    expect(added).not.toContain('Satış temsilcisi')
    expect(await harness.dispatch<string[]>('base.add-business-roles.v1', {}, companyId)).toEqual([])
    const roles = await harness.query<Array<{ name: string; permissions: string[] }>>('base.list-roles.v1', {}, companyId)
    const agent = roles.find((r) => r.name === 'Destek temsilcisi')!.permissions
    expect(agent).toContain('helpdesk.ticket.reply')
    expect(agent).not.toContain('helpdesk.ticket.read-all')
    expect((await web.get('/base/roles')).text).not.toContain('Hazır rolleri ekle')
  })

  it('açılmış hazır rolün eksik izni ekranda görünür; tek düğmeyle eklenir, rolün kendi izinleri kalır', async () => {
    type Role = { id: string; name: string; version: number; permissions: string[] }
    const role = async () => (await harness.query<Role[]>('base.list-roles.v1', {}, companyId)).find((r) => r.name === 'Destek temsilcisi')!
    const full = await role()
    expect((await web.get('/base/roles')).text).not.toContain('izin eksik')
    const own = 'hr.employee.read'
    await harness.dispatch('base.update-role.v1', { id: full.id, version: full.version, permissions: [...full.permissions.filter((p) => p !== 'contacts.partner.read-all'), own] }, companyId)
    expect((await web.get('/base/roles')).text).toContain('1 izin eksik')
    const page = await web.get(`/base/roles/${full.id}`)
    expect(page.text).toContain('Eksik izinleri ekle')
    expect(page.text).not.toContain('@!component')
    expect((await web.post(`/base/roles/${full.id}/complete`, { version: String((await role()).version) })).status).toBe(303)
    expect((await role()).permissions.toSorted()).toEqual([...full.permissions, own].toSorted())
    expect((await web.get(`/base/roles/${full.id}`)).text).not.toContain('Eksik izinleri ekle')
  })

  it('ekranlar açılır; yanıt, şablon ve hatalı yanıt formda çalışır', async () => {
    const t = await open({ partnerId: partner, teamId: team, assigneeId: users.can, subject: '<b>Ekran</b>' })
    const macro = await run<Doc>('create-macro', { name: 'Karşılama', body: 'Sayın {musteri}, {bilet} kaydınız alındı.', nextStatus: 'pending_customer', active: true })
    await run('create-category', { name: 'Arıza' })
    const category = (await ask<Doc[]>('list-categories'))[0]!
    const lists = ['teams', 'team-members', 'categories', 'sla-policies', 'macros', 'mailboxes', 'tickets']
    const members = await ask<Doc[]>('list-team-members')
    const pages = [
      'workspace', 'settings', ...lists, ...lists.map((x) => `${x}/new`), `teams/${team}`, `team-members/${members[0]!.id}`, `categories/${category.id}`, `macros/${macro.id}`,
      'tickets/mine', 'tickets/team', 'tickets/unassigned', 'tickets/board', 'tickets/reports/summary', `tickets/new?partnerId=${partner}`, `tickets/${t.id}`,
    ]
    const anonymous = harness.client()
    for (const path of pages) {
      const page = await web.get(`/helpdesk/${path}`)
      expect(page.status, path).toBe(200)
      expect(page.text.includes('@!component'), path).toBe(false)
      expect((await anonymous.get(`/helpdesk/${path}`)).status, path).not.toBe(200)
    }
    const url = `/helpdesk/tickets/${t.id}`
    const card = (await web.get(`${url}?macro=${macro.id}`)).text
    for (const text of ['Yazışma', 'İlk yanıt hedefi', 'Çözüm hedefi', `Sayın Ayşe Kaya, ${t.number} kaydınız alındı.`]) expect(card).toContain(text)
    expect((await web.post(`${url}/reply`, { body: '' })).status).toBe(422)
    expect((await web.post(`${url}/reply`, { body: '<script>alert(1)</script>', status: 'pending_customer' })).status).toBe(303)
    const after = (await web.get(url)).text
    expect(after).toContain('&lt;script&gt;alert(1)')
    expect(after).not.toContain('<script>alert(1)')
    expect((await get(t.id)).status).toBe('pending_customer')

    const can = harness.client()
    await can.login('can@acme.test', PASSWORD)
    await can.get('/')
    expect((await can.get('/helpdesk/tickets/mine')).text).toContain(t.number)
    expect((await can.get('/helpdesk/workspace')).text).toContain(t.number)
    for (const path of ['mailboxes', 'settings']) expect((await can.get(`/helpdesk/${path}`)).status, path).not.toBe(200)
  }, 30_000)
})
