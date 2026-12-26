/**
 * hr modülünün zimmet, belge, vardiya, masraf ve self servis bölümü (Modül Kitapçığı hr, v1.1). Kitapçığın kabul
 * kriteri "kabul 5" ile işaretlidir.
 */
import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const PASSWORD = 'Guclu-Anahtar-12'
interface Doc {
  id: string
  version: number
  number: string
  status: string
}
interface Expense extends Doc {
  amountTotal: string
  approverUserId: string | null
  paymentNo: string
}
interface Gap {
  employeeId: string
  typeId: string
  state: string
}
// Uygulama günü Türkiye saatine göre alır; UTC günü 21.00'den sonra bir gün geride kalır.
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date())
const shift = (date: string, by: number) => new Date(Date.parse(date) + by * 86_400_000).toISOString().slice(0, 10)

describe('İnsan kaynakları: zimmet, belge, vardiya, masraf', () => {
  let harness: HttpHarness
  let web: CookieClient
  let companyId: string
  let bank: string
  let position: string
  const users: Record<string, string> = {}
  const people: Record<string, Doc> = {}
  const codes: Record<string, Record<string, string>> = {}

  const cmd = <T = Doc>(name: string, input: unknown, user?: string) => harness.dispatch<T>(`${name}.v1`, input, companyId, user)
  const run = <T = Doc>(name: string, input: unknown, user?: string) => cmd<T>(`hr.${name}`, input, user)
  const ask = <T>(name: string, input: unknown = {}, user?: string) => harness.query<T>(`hr.${name}.v1`, input, companyId, user)
  const events = (name: string) => {
    const file = new Database(harness.dbFile, { readonly: true })
    const rows = file.prepare('SELECT payload FROM core_outbox WHERE event_name = ?').all(name) as Array<{ payload: string }>
    file.close()
    return rows.map((r) => JSON.parse(r.payload) as Record<string, unknown>)
  }
  const deliver = async () => {
    for (let i = 0; i < 3; i++) await harness.drainOutbox()
  }
  /** Kaynağın muhasebe fişleri: hesap → borç eksi alacak */
  const posted = async (module: string, type: string, id: string) =>
    (await harness.query<Array<{ lines: Array<{ accountCode: string; debit: string; credit: string }> }>>('accounting.get-entries-by-source.v1', { module, type, id }, companyId)).map((e) =>
      Object.fromEntries(e.lines.map((l) => [l.accountCode, Number(l.debit) - Number(l.credit)]))
    )
  const account = async (name: string, permissions: string[]) => {
    const role = await cmd('base.create-role', { name: `Rol ${name}`, permissions })
    const user = await cmd('base.create-user', { name, email: `${name}@acme.test`, password: PASSWORD })
    await cmd('base.set-user-roles', { userId: user.id, roleIds: [role.id] })
    users[name] = user.id
    return user.id
  }
  const hire = async (firstName: string, over: { userId?: string; managerId?: string }) => {
    const { managerId, ...rest } = over
    const e = await run('create-employee', { firstName, lastName: 'Yılmaz', birthDate: '1990-05-01', ...rest })
    const draft = await run('create-employment', { employeeId: e.id, startDate: '2024-01-08', departmentId: codes.departments!.SUBE, positionId: position, contractType: 'indefinite', workType: 'full', ...(managerId ? { managerId } : {}) })
    await run('start-employment', { id: draft.id, version: draft.version })
    return e
  }
  const line = (over: Record<string, unknown> = {}) => ({ spentOn: shift(today, -2), categoryId: codes.categories!.YOL, description: 'Taksi', receiptNo: 'F-1', taxAmount: '20', amount: '120', ...over })
  const expense = (lines: unknown[], user?: string) => run<Expense>('create-expense', { employeeId: people.can!.id, subject: 'Müşteri ziyareti', lines }, user)
  const act = (step: string, doc: Doc, over: Record<string, unknown> = {}, user?: string) => run<Expense>(`${step}-expense`, { id: doc.id, version: doc.version, ...over }, user)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'finance', 'accounting', 'hr'], env: { ATLAS_FIELD_KEYS: `k1:${randomBytes(32).toString('base64')}` } })
    companyId = (await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', { company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' }, admin: { name: 'Sistem Yöneticisi', email: 'admin@acme.test', password: PASSWORD } })).companyId
    for (const name of ['document-types', 'shifts', 'expense-categories', 'leave-types']) await run(`load-default-${name}`, {})
    const byCode = async (list: string) => Object.fromEntries((await ask<Array<{ id: string; code: string }>>(list)).map((x) => [x.code, x.id]))
    codes.types = await byCode('list-document-types')
    codes.shifts = await byCode('list-shifts')
    codes.categories = await byCode('list-expense-categories')
    const root = await run('create-department', { code: 'OPR', name: 'Operasyon', costCenter: 'MM-10' })
    codes.departments = { OPR: root.id, SUBE: (await run('create-department', { code: 'SUBE', name: 'Şube', parentId: root.id })).id }
    position = (await run('create-position', { code: 'SOF', name: 'Şoför', departmentId: codes.departments.SUBE, headcount: 5 })).id
    bank = (await cmd('finance.create-bank-account', { code: 'BNK', name: 'Vadesiz', type: 'current', currencyCode: 'TRY', openingBalance: '50000' })).id
    await cmd('accounting.create-cost-center', { code: 'MM-10', name: 'Operasyon', type: 'service' })
    await cmd('accounting.open-fiscal-year', { year: Number(today.slice(0, 4)), costSet: '7A' })
    const own = ['hr.self-service.use', 'hr.employee.read', 'hr.expense-category.read', ...['read', 'create', 'update', 'submit', 'cancel'].map((x) => `hr.expense.${x}`), 'hr.asset-issue.read', 'hr.shift-assignment.read', 'hr.employee-document.read']
    const [burak, can] = [await account('burak', [...own, 'base.approval.read', 'hr.expense.approve', 'hr.expense.reject']), await account('can', [...own, 'base.approval.read', 'hr.expense.approve'])]
    people.burak = await hire('Burak', { userId: burak })
    people.can = await hire('Can', { userId: can, managerId: people.burak.id })
    people.deniz = await hire('Deniz', {})
    web = harness.client()
    await web.login('can@acme.test', PASSWORD)
  }, 120_000)
  afterAll(() => harness?.close())

  it('kabul 5: açık zimmeti olan personel çıkarılırken ekran uyarır; iade edilince uyarı kalkar', async () => {
    const warnings = async () => {
      const mine = (await ask<Array<Doc & { employeeId: string }>>('list-employments')).find((e) => e.employeeId === people.deniz!.id)!
      return ask<string[]>('get-employment-warnings', { id: mine.id })
    }
    expect(await warnings()).toEqual([])
    const draft = await run('create-asset-issue', { employeeId: people.deniz!.id, item: 'Dizüstü bilgisayar', category: 'computer', serialNo: 'SN-1', issuedOn: shift(today, -30) })
    const issued = await run('issue-asset-issue', { id: draft.id, version: draft.version })
    expect(await warnings()).toEqual([expect.stringContaining('Dizüstü bilgisayar')])
    await expect(run('return-asset-issue', { id: issued.id, version: issued.version, returnedOn: shift(today, -31) })).rejects.toThrow()
    expect(await run('return-asset-issue', { id: issued.id, version: issued.version, returnedOn: today })).toMatchObject({ status: 'returned' })
    expect(await warnings()).toEqual([])
  })

  it('zorunlu belge eksik görünür; geçerlilik türden hesaplanır; yenisi eklenince uyarı kalkar', async () => {
    const gaps = async () => (await ask<Gap[]>('list-document-gaps')).filter((g) => g.employeeId === people.can!.id)
    const { KIMLIK, SRC, PSIKOTEKNIK } = codes.types!
    expect((await gaps()).map((g) => [g.typeId, g.state])).toContainEqual([KIMLIK, 'missing'])
    expect((await gaps()).some((g) => g.typeId === SRC)).toBe(false)
    // Pozisyona bağlanan belge yalnızca o pozisyondakilerden istenir.
    await run('create-document-requirement', { typeId: SRC, positionId: position })
    expect((await gaps()).map((g) => [g.typeId, g.state])).toContainEqual([SRC, 'missing'])
    await run('create-employee-document', { employeeId: people.can!.id, typeId: KIMLIK, issuedOn: '2024-01-08' })
    expect((await gaps()).some((g) => g.typeId === KIMLIK)).toBe(false)
    const old = await run<Doc & { validUntil: string }>('create-employee-document', { employeeId: people.can!.id, typeId: PSIKOTEKNIK, issuedOn: '2020-03-15' })
    expect(old.validUntil).toBe('2025-03-15')
    expect((await gaps()).map((g) => [g.typeId, g.state])).toContainEqual([PSIKOTEKNIK, 'expired'])
    await run('create-employee-document', { employeeId: people.can!.id, typeId: PSIKOTEKNIK, issuedOn: today })
    expect((await gaps()).some((g) => g.typeId === PSIKOTEKNIK)).toBe(false)
  })

  it('personelin bir günde tek vardiyası olur; plan haftayı gösterir', async () => {
    const input = { employeeId: people.can!.id, shiftId: codes.shifts!.GUNDUZ, startDate: '2026-03-02' }
    await run('create-shift-assignment', { ...input, endDate: '2026-03-04' })
    await expect(run('create-shift-assignment', { ...input, startDate: '2026-03-04' })).rejects.toThrow()
    await run('create-shift-assignment', { ...input, shiftId: codes.shifts!.GECE, startDate: '2026-03-05' })
    const plan = await ask<{ from: string; rows: Array<{ employeeId: string; cells: Array<{ shift: { code: string } | null }> }> }>('get-shift-plan', { date: '2026-03-06' }, users.can)
    expect(plan.from).toBe('2026-03-02')
    // Kişi yalnızca kendini ve ekibini görür.
    expect(plan.rows.map((r) => r.employeeId)).toEqual([people.can!.id])
    expect(plan.rows[0]!.cells.map((c) => c.shift?.code ?? null).slice(0, 5)).toEqual(['GUNDUZ', 'GUNDUZ', 'GUNDUZ', 'GECE', 'GECE'])
  })

  it('masraf: yönetici onaylar, finansta ödeme talebi açılır, ödenince "Ödendi" olur; fiş iptali geri alır', async () => {
    await expect(expense([line({ receiptNo: '' })], users.can)).rejects.toThrow()
    const draft = await expense([line(), line({ categoryId: codes.categories!.YEMEK, receiptNo: 'F-2', taxAmount: '', amount: '80.50' })], users.can)
    expect(draft.amountTotal).toBe('200.50')
    const sent = await act('submit', draft, {}, users.can)
    expect(sent).toMatchObject({ status: 'submitted', approverUserId: users.burak })
    await expect(act('approve', sent, {}, users.can)).rejects.toThrow(/kendi masrafı/)
    const approved = await act('approve', sent, {}, users.burak)
    expect(events('hr.expense-approved.v1')).toEqual([expect.objectContaining({ expenseId: draft.id, amount: '200.50', taxAmount: '20.00', costCenter: 'MM-10' })])
    await expect(act('pay', approved)).rejects.toThrow(/finans yapar/)
    await deliver()
    const [request] = await harness.query<Array<{ id: string; amount: string; payeeName: string; dueDate: string }>>('finance.list-payment-requests.v1', { status: 'open' }, companyId)
    expect(request).toMatchObject({ payeeName: 'Can Yılmaz', dueDate: shift(today, 7) })
    expect(Number(request!.amount)).toBe(200.5)
    expect(await posted('hr', 'expense', draft.id)).toEqual([{ 191: 20, 740: 180.5, 335: -200.5 }])
    const { cashEntryId } = await cmd<{ cashEntryId: string }>('finance.pay-payment-requests', { ids: [request!.id], bankAccountId: bank })
    await deliver()
    const paid = await ask<Expense>('get-expense', { id: draft.id })
    expect(paid).toMatchObject({ status: 'paid' })
    expect(paid.paymentNo).not.toBe('')
    // Ödeme masrafı ikinci kez gidere yazmaz, personele borcu kapatır.
    expect(await posted('finance', 'cash_entry', cashEntryId)).toEqual([{ 335: 200.5, 102: -200.5 }])
    const entry = await harness.query<Doc>('finance.get-cash-entry.v1', { id: cashEntryId }, companyId)
    await cmd('finance.cancel-cash-entry', { id: entry.id, version: entry.version, reason: 'Yanlış hesap' })
    await deliver()
    const reopened = await ask<Expense>('get-expense', { id: draft.id })
    expect(reopened).toMatchObject({ status: 'approved', paymentNo: '' })
    // Onaylı masrafı kişi kendisi iptal edemez; yönetici iptal edince ödeme talebi de kapanır.
    await expect(act('cancel', reopened, {}, users.can)).rejects.toThrow(/kendi masrafı/)
    await act('cancel', reopened)
    await deliver()
    expect(await harness.query('finance.list-payment-requests.v1', { status: 'open' }, companyId)).toEqual([])
    expect(await posted('hr', 'expense', draft.id)).toHaveLength(2)
  })

  it('aynı fiş ikinci kez istenirse ekran uyarır; ret nedeni personele görünür', async () => {
    const first = await expense([line({ receiptNo: 'F-9' })], users.can)
    const second = await expense([line({ receiptNo: 'F-9' })], users.can)
    expect((await ask<{ warnings: string[] }>('get-expense-check', { id: second.id })).warnings).toEqual([expect.stringContaining(first.number)])
    const sent = await act('submit', second, {}, users.can)
    expect(await act('reject', sent, { rejectReason: 'Fiş daha önce girilmiş' }, users.burak)).toMatchObject({ status: 'rejected' })
    const page = await web.get(`/hr/expenses/${second.id}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Fiş daha önce girilmiş')
  })

  it('Bilgilerim: kişi kendi kaydını görür, yalnızca iletişim bilgisini değiştirir', async () => {
    const page = await web.get('/hr/me')
    expect(page.status).toBe(200)
    expect(page.text).toContain('Can Yılmaz')
    expect(page.text).not.toContain('Deniz Yılmaz')
    const me = await ask<{ employee: { version: number } }>('get-my-staff', {}, users.can)
    const saved = await web.post('/hr/me', { version: String(me.employee.version), phone: '0532 000 00 00', address: 'Ankara', firstName: 'Başka' })
    expect(saved.status).toBe(303)
    expect(await ask('get-employee', { id: people.can!.id })).toMatchObject({ phone: '0532 000 00 00', firstName: 'Can' })
    // Personele bağlı olmayan kullanıcıya açıklama gösterilir.
    const admin = harness.client()
    await admin.login('admin@acme.test', PASSWORD)
    expect((await admin.get('/hr/me')).text).toContain('Personel kaydınız bağlı değil')
    const [asset] = await ask<Doc[]>('list-asset-issues')
    for (const [path, text] of [
      ['/hr/document-gaps', 'Kimlik fotokopisi'],
      ['/hr/document-gaps?state=expiring', 'Belge takibi'],
      ['/hr/shift-plan?date=2026-03-03', 'Gündüz'],
      ['/hr/organization', '2 açık'],
      [`/hr/asset-issues/${asset!.id}/print`, 'Zimmet iade tutanağı'],
      ['/hr/workspace', 'Vardiya planı'],
    ] as const) {
      const res = await admin.get(path)
      expect([path, res.status]).toEqual([path, 200])
      expect([path, res.text.includes(text)]).toEqual([path, true])
    }
    expect((await web.get('/hr/organization')).status).toBe(403)
  })
})
