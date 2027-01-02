/** İK'nın günlük işi: SGK bildirimleri, işe alış, çıkış planı, kontrol listesi, toplu işlemler, çıktılar (ADR-0083). */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { localDate } from '@atlas/sdk'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { demoIban, demoTckn } from '../demo/setup/identifiers.ts'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const PASSWORD = 'Guclu-Anahtar-12'
interface Doc {
  id: string
  version: number
  number: string
  status: string
  employeeId: string
}
interface Filing {
  kind: string
  sourceId: string
  employeeName: string
  dueDate: string
  state: string
  changed: boolean
}
interface Journey {
  phase: string
  steps: Array<{ key: string; state: string; href: string; detail: string }>
}
interface Agenda {
  todos: Array<{ title: string; href: string }>
  headcount: number | null
  away: Array<{ name: string }> | null
  waiting: number
  sgk: { late: number; due: number } | null
}
const today = localDate(new Date())
const shift = (by: number, date = today) => new Date(Date.parse(date) + by * 86_400_000).toISOString().slice(0, 10)
const tr = (iso: string) => iso.split('-').reverse().join('.')

describe('İnsan kaynakları · günlük iş', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let admin: string
  let department: string
  let position: string
  const leaveTypes: Record<string, string> = {}

  const cmd = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`${name}.v1`, input, companyId, user)
  const run = <T = Doc>(name: string, input: unknown, user?: string) => cmd<T>(`hr.${name}`, input, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`hr.${name}.v1`, input, companyId, user)
  const filings = async () => (await ask<{ pending: Filing[]; filed: Filing[] }>('get-sgk-filings'))
  const pending = async (sourceId: string) => (await filings()).pending.find((f) => f.sourceId === sourceId)
  const journey = (id: string) => ask<Journey>('get-employment-journey', { id })
  const stateOf = (j: Journey, key: string) => j.steps.find((s) => s.key === key)?.state
  const hire = async (firstName: string, startDate: string, over: Record<string, unknown> = {}) => {
    const draft = await run('hire-employee', { person: { firstName, lastName: 'Yılmaz', birthDate: '1990-05-01' }, job: { startDate, departmentId: department, positionId: position, contractType: 'indefinite', workType: 'full', ...over } })
    return startDate <= today ? run('start-employment', { id: draft.id, version: draft.version }) : draft
  }
  const deliver = async () => {
    for (let i = 0; i < 3; i++) await harness.drainOutbox()
  }

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'accounting', 'hr', 'payroll'], env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` } })
    ;({ companyId, userId: admin } = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: 'admin@acme.test', password: PASSWORD } }))
    for (const name of ['leave-types', 'termination-codes', 'document-types']) await run(`load-default-${name}`, {})
    for (const x of await ask<Array<{ id: string; code: string }>>('list-leave-types')) leaveTypes[x.code] = x.id
    department = (await run('create-department', { code: 'URT', name: 'Üretim' })).id
    position = (await run('create-position', { code: 'OPR', name: 'Operatör' })).id
    web = harness.client()
    await web.login('admin@acme.test', PASSWORD)
    await web.get('/')
  }, 120_000)
  afterAll(() => harness?.close())

  it('takip başlayınca giriş bildirgesi son günüyle çıkar, kaydedilince düşer, tarih değişince yeniden istenir', async () => {
    const old = await hire('Eski', '2020-01-06')
    const draft = await hire('Yeni', shift(5))
    expect(await ask('get-sgk-filings')).toEqual({ started: false, pending: [], filed: [] })
    const s = await ask<Record<string, unknown>>('get-settings')
    await web.post('/hr/settings', { version: String(s.version), probationMonths: '2', expensePaymentDays: '7', sgkTrackingFrom: shift(-60), responsibleUserId: admin })
    expect((await filings()).pending.map((f) => f.sourceId)).toEqual([draft.id])
    expect(await pending(draft.id)).toMatchObject({ kind: 'entry', dueDate: shift(4), state: 'due' })
    expect(await pending(old.id)).toBeUndefined()

    await expect(run('record-sgk-filing', { kind: 'entry', sourceId: draft.id, filedOn: shift(1) })).rejects.toThrow()
    expect((await web.get('/hr/sgk-filings')).text).toContain('Yeni Yılmaz')
    expect((await web.post('/hr/sgk-filings', { kind: 'entry', sourceId: draft.id, filedOn: today, reference: 'SGK-1' })).status).toBe(303)
    expect((await filings()).filed).toMatchObject([{ sourceId: draft.id, state: 'filed' }])
    await expect(run('delete-employment', { id: draft.id })).rejects.toThrow()

    const d = await ask<Doc & Record<string, unknown>>('get-employment', { id: draft.id })
    await run('update-employment', { id: d.id, version: d.version, employeeId: d.employeeId, startDate: shift(8), departmentId: department, positionId: position, contractType: 'indefinite', workType: 'full' })
    expect(await pending(draft.id)).toMatchObject({ dueDate: shift(7), changed: true })
    await web.post('/hr/sgk-filings/undo', { kind: 'entry', sourceId: draft.id })
    expect(await pending(draft.id)).toMatchObject({ changed: false })
  })

  it('işe alış tek ekrandan yapılır; hata alanında görünür ve yarım kayıt kalmaz', async () => {
    expect((await web.get('/hr/hiring/new')).text).toContain('İşe alış')
    const form = { firstName: 'Seda', lastName: 'Ak', birthDate: '1995-04-02', nationalId: '12345678901', startDate: shift(3), departmentId: department, positionId: position, contractType: 'indefinite', workType: 'full' }
    const count = async () => (await ask<unknown[]>('list-employees')).length
    const before = await count()
    const bad = await web.post('/hr/hiring/new', form)
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('value="Seda"')
    expect(await count()).toBe(before)

    const done = await web.post('/hr/hiring/new', { ...form, nationalId: demoTckn(901), iban: demoIban(901) })
    expect(done.status).toBe(303)
    const id = /employments\/([^?]+)/.exec(done.headers.get('location')!)![1]!
    const j = await journey(id)
    expect(j.phase).toBe('entry')
    expect([stateOf(j, 'identity'), stateOf(j, 'sgk_entry'), stateOf(j, 'documents'), stateOf(j, 'start'), stateOf(j, 'wage')]).toEqual(['done', 'todo', 'todo', 'info', 'todo'])
    const page = await web.get(`/hr/employments/${id}?saved=hired`)
    expect(page.text).toContain('İşe giriş listesi')
    expect(page.text).toContain('Seda Ak')
    const employeeId = (await ask<Doc>('get-employment', { id })).employeeId
    await cmd('payroll.create-contract', { employeeId, validFrom: shift(3), isMinimumWage: true, wageType: 'gross', wagePeriod: 'monthly', sgkStatus: 'normal' })
    expect(stateOf(await journey(id), 'wage')).toBe('done')
  })

  it('belirli süreli sözleşmede bitiş istenir, belirsizde alınmaz', async () => {
    const job = { departmentId: department, positionId: position, workType: 'full', startDate: shift(-10) }
    const person = { firstName: 'Sure', lastName: 'Li', birthDate: '1991-01-01' }
    await expect(run('hire-employee', { person, job: { ...job, contractType: 'indefinite', contractEnd: shift(20) } })).rejects.toThrow()
    const draft = await run('hire-employee', { person, job: { ...job, contractType: 'fixed', contractEnd: shift(20) } })
    await run('start-employment', { id: draft.id, version: draft.version })
    expect((await ask<Agenda>('get-agenda')).todos.some((t) => t.href === `/hr/employments/${draft.id}` && /sözleşme/i.test(t.title))).toBe(true)
  })

  it('çıkış planı ihbarı ve kıdemi gösterir, liste zimmeti ve çıkış sonrası işleri izler', async () => {
    const job = await hire('Kadir', '2020-01-06')
    const plan = await ask<{ noticeWeeks: number; noticeLastDay: string; seniority: { years: number } }>('get-exit-plan', { id: job.id, noticeOn: '2026-01-05', endDate: '2026-03-02' })
    expect(plan).toMatchObject({ noticeWeeks: 8, noticeLastDay: '2026-03-02', seniority: { years: 6, months: 1 }, releaseFrom: '2026-04-02' })
    const asset = await run('create-asset-issue', { employeeId: job.employeeId, item: 'Telefon', category: 'phone', issuedOn: shift(-30) })
    const issued = await run('issue-asset-issue', { id: asset.id, version: asset.version })

    expect((await web.get(`/hr/employments/${job.id}/exit`)).text).toContain('8 hafta')
    const code = (await ask<Array<{ id: string; code: string }>>('list-termination-codes')).find((c) => c.code === '03')!.id
    expect((await web.post(`/hr/employments/${job.id}/exit`, { noticeOn: shift(-5), endDate: '', version: String(job.version) })).status).toBe(422)
    const saved = await web.post(`/hr/employments/${job.id}/exit`, { noticeOn: shift(-5), endDate: today, terminationCodeId: code, terminationReason: 'İstifa', version: String(job.version) })
    expect(saved.status).toBe(303)
    const planned = await journey(job.id)
    expect(planned.phase).toBe('exit')
    expect([stateOf(planned, 'reason'), stateOf(planned, 'assets'), stateOf(planned, 'terminate'), stateOf(planned, 'sgk_exit')]).toEqual(['done', 'todo', 'todo', 'todo'])
    expect((await web.get(`/hr/employments/${job.id}`)).text).toContain('Çıkış listesi')

    await run('return-asset-issue', { id: issued.id, version: issued.version, returnedOn: today })
    await cmd('payroll.create-contract', { employeeId: job.employeeId, validFrom: '2026-01-01', isMinimumWage: false, wageType: 'gross', wagePeriod: 'monthly', sgkStatus: 'normal', amount: '60000' })
    await cmd('payroll.load-parameter-pack', {})
    const open = await ask<Doc>('get-employment', { id: job.id })
    await run('terminate-employment', { id: open.id, version: open.version })
    await deliver()
    const after = await journey(job.id)
    expect([stateOf(after, 'assets'), stateOf(after, 'terminate'), stateOf(after, 'settlement'), stateOf(after, 'certificate')]).toEqual(['done', 'done', 'todo', 'info'])
    expect(await pending(job.id)).toMatchObject({ kind: 'exit', dueDate: shift(10), state: 'due' })

    const certificate = await web.get(`/hr/employments/${job.id}/certificate`)
    expect(certificate.text).toContain('Çalışma belgesi')
    expect(certificate.text).toContain('Acme Ticaret A.Ş.')
    const settlement = after.steps.find((s) => s.key === 'settlement')!.href
    const release = await web.get(`${settlement}/release`)
    expect(release.text).toContain('İbraname')
    expect(release.text).toContain('kesinleşmedi')
  })

  it('personel listesi denetlenir, kalan izinle birlikte aktarılır; sorunlu satırda kayıt oluşmaz', async () => {
    const head = 'Ad soyad\tTCKN\tDoğum tarihi\tİşe giriş\tDepartman\tPozisyon\tKalan izin\tYönetici'
    const rows = [`Nil Ersoy\t${demoTckn(911)}\t1.2.1990\t3.1.2022\tPazarlama\tUzman\t12,5\tAli Can Uz`, `Ali Can Uz\t${demoTckn(912)}\t5.6.1980\t1.9.2015\tÜretim\tOperatör\t-2\t`]
    const post = (intent: string, content: string, createMissing = 'true') => web.post('/hr/people-import', { intent, content, balanceDate: today, createMissing })
    const bad = await post('preview', `${head}\n${rows[0]}\nX Y\t123\t31.2.1990\t3.1.2022\tÜretim\tOperatör\t\t`)
    expect(bad.text).toContain('TCKN geçerli değil')
    expect(bad.text).not.toContain('value="import"')
    const ok = await post('preview', [head, ...rows].join('\n'))
    expect(ok.text).toContain('Açılacak departmanlar: Pazarlama')
    const previewed = await ask<{ rows: Array<{ nationalId: string }> }>('preview-people-import', { content: [head, ...rows].join('\n'), balanceDate: today, createMissing: true })
    expect(previewed.rows[0]!.nationalId).not.toBe(demoTckn(911))
    const file = await web.upload('/hr/people-import', { intent: 'preview', content: '', balanceDate: today, createMissing: 'true' }, { field: 'file', name: 'personel.csv', content: [head, ...rows].join('\n').replaceAll('\t', ';') })
    expect(file.text).toContain('Açılacak departmanlar: Pazarlama')
    const count = async () => (await ask<Array<{ id: string; name: string; managerId?: string }>>('list-employees'))
    const before = (await count()).length
    await expect(run('import-people', { content: `${head}\nX Y\t123\t1.2.1990\t3.1.2022\tÜretim\tOperatör\t\t`, balanceDate: today })).rejects.toThrow()
    expect((await count()).length).toBe(before)
    expect((await post('import', [head, ...rows].join('\n'))).status).toBe(303)
    const people = await count()
    expect(people.length).toBe(before + 2)
    const [nil, ali] = ['Nil Ersoy', 'Ali Can Uz'].map((n) => people.find((p) => p.name === n)!)
    const left = async (employeeId: string) => Number((await ask<{ balance: { remaining: string } }>('get-leave-register', { employeeId })).balance.remaining)
    expect([await left(nil!.id), await left(ali!.id)]).toEqual([12.5, -2])
    // Hak ediş işi sonradan çalışınca geçmiş yıllar yeniden eklenmez.
    await run('run-daily', {})
    expect([await left(nil!.id), await left(ali!.id)]).toEqual([12.5, -2])
    expect((await web.get(`/hr/employees/${nil!.id}/leave-register`)).text).toContain('Yıllık ücretli izin kayıt belgesi')
    await expect(run('import-people', { content: [head, ...rows].join('\n'), balanceDate: today, createMissing: true })).rejects.toThrow()
  })

  it('toplu izin onaylı yazılır, çakışan kişi engeliyle görünür; izin formu basılır', async () => {
    const weekday = [7, 8, 9].map((n) => shift(n)).find((d) => ![0, 6].includes(new Date(d).getUTCDay()))!
    const input = { typeId: leaveTypes.IDARI ?? leaveTypes.YILLIK!, startDate: weekday, endDate: weekday }
    const rows = async () => ask<Array<{ employeeId: string; name: string; problem: string }>>('preview-bulk-leave', input)
    const open = (await rows()).filter((r) => !r.problem)
    expect(open.length).toBeGreaterThan(1)
    const page = await web.post('/hr/bulk-leave', { ...input, intent: 'preview' })
    expect(page.text).toContain('value="create"')
    const done = await web.post('/hr/bulk-leave', { ...input, intent: 'create', 'employeeIds[]': open.slice(0, 2).map((r) => r.employeeId) })
    expect(done.text).toContain('2 kişiye izin yazıldı')
    expect((await rows()).filter((r) => open.slice(0, 2).some((o) => o.employeeId === r.employeeId)).every((r) => r.problem)).toBe(true)
    const made = (await ask<Array<Doc & { startDate: string }>>('list-leave-requests')).filter((l) => l.startDate === weekday)
    expect(made.map((l) => l.status)).toEqual(['approved', 'approved'])
    expect((await web.get(`/hr/leave-requests/${made[0]!.id}/print`)).text).toContain('İzin formu')
    await expect(run('create-bulk-leave', { ...input, typeId: leaveTypes.RAPOR, employeeIds: [open[0]!.employeeId] })).rejects.toThrow()
  })

  it('üç günlük rapor bitince bildirim ister, iki günlük istemez', async () => {
    const job = await hire('Rapor', '2023-01-02')
    const report = async (from: number, to: number, documentNo: string) => {
      const draft = await run('create-leave-request', { employeeId: job.employeeId, typeId: leaveTypes.RAPOR, startDate: shift(from), endDate: shift(to), documentNo })
      const sent = await run('submit-leave-request', { id: draft.id, version: draft.version }, admin)
      return run('approve-leave-request', { id: sent.id, version: sent.version }, admin)
    }
    const [long, short] = [await report(-12, -8, 'R-1'), await report(-5, -4, 'R-2')]
    expect(await pending(long.id)).toMatchObject({ kind: 'absence', dueDate: expect.stringMatching(/-26$/) })
    expect(await pending(short.id)).toBeUndefined()
  })

  it('çalışma alanı işleri gösterir; yetkisiz kullanıcı SGK ve personel bilgisini görmez', async () => {
    const a = await ask<Agenda>('get-agenda')
    expect(a.sgk!.due).toBeGreaterThan(0)
    expect(a.headcount).toBeGreaterThan(3)
    const page = await web.get('/hr/workspace')
    expect(page.status).toBe(200)
    expect(page.text).toContain('İlgilenmeniz gerekenler')
    expect(page.text).toContain('İşe al')
    const role = await cmd('base.create-role', { name: 'Dar', permissions: ['hr.workspace.read', 'hr.self-service.use'] })
    const user = await cmd('base.create-user', { name: 'Dar', email: 'dar@acme.test', password: PASSWORD })
    await cmd('base.set-user-roles', { userId: user.id, roleIds: [role.id] })
    expect(await ask('get-agenda', {}, user.id)).toEqual({ todos: [], headcount: null, away: null, waiting: 0, sgk: null, celebrations: [] })
    await expect(ask('get-sgk-filings', {}, user.id)).rejects.toThrow()
    const narrow = harness.client()
    await narrow.login('dar@acme.test', PASSWORD)
    expect((await narrow.get('/hr/workspace')).text).not.toContain('SGK bildirimi')
    for (const path of ['/hr/sgk-filings', '/hr/hiring/new', '/hr/people-import', '/hr/bulk-leave']) expect((await narrow.get(path)).status).toBe(403)
  })

  it('hatırlatma: yarın son günü olan bildirim sorumluya gider', async () => {
    await hire('Yarin', shift(2))
    expect(await run<{ sent: number }>('send-reminders', {})).toMatchObject({ sent: expect.any(Number) })
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      const rows = db.prepare("SELECT title, body FROM core_notifications WHERE kind = 'hr.sgk-due' AND user_id = ?").all(admin)
      expect(rows).toContainEqual({ title: 'Son gün yarın: SGK işe giriş bildirgesi', body: `Yarin Yılmaz · ${tr(shift(1))}` })
    } finally {
      db.close()
    }
  })
})
