/**
 * Toplu personel aktarma (ADR-0083). Önce denetlenir; sorunlu satır varken hiçbir kayıt oluşmaz. Kayıtlar modülün kendi
 * komutlarıyla tek transaction'da açılır. Kalan izin, kıdemden hesaplanan haklarla farkı kadar devir satırıyla eşitlenir.
 */
import { ValidationError, __, isValidIban, isValidTckn, normalizeIban, sourceText } from '@atlas/kernel'
import { InputReader, localDate, type CommandBus, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateDepartment,
  CreateEmployee,
  CreateEmployment,
  CreatePosition,
  ImportPeople,
  PreviewPeopleImport,
  StartEmployment,
  UpdateEmployeeIdentity,
  type PeopleImportInput,
  type PeopleImportPreviewDto,
  type PeopleImportRowDto,
} from '../contracts/index.ts'
import { days, daysText, isDate, sumDays } from '../domain/leave.ts'
import { readDate, readDays, readGender, readMarital, readPeopleTable, readWorkType, sameName, type PeopleColumn, type PeopleRow } from './people-table.ts'
import { mask } from './identity.ts'
import { annualType } from './leave.ts'
import type { StaffTables } from './rows.ts'

const IMPORT = { permission: 'hr.employee.import' } as const
const MAX_ROWS = 500
const MAX_CONTENT = 1_000_000

interface Plan {
  readonly row: PeopleRow
  readonly birth: string
  readonly start: string
  readonly iban: string
  readonly leave: string | undefined
  readonly problem: string
}
interface Checked {
  readonly problem: string
  readonly plans: readonly Plan[]
  readonly departments: readonly string[]
  readonly positions: readonly string[]
}

const columnName = (key: PeopleColumn | 'empty'): string =>
  ({ name: __('Ad soyad'), birth: __('Doğum tarihi'), start: __('İşe giriş tarihi'), department: __('Departman'), position: __('Pozisyon') } as Partial<Record<PeopleColumn | 'empty', string>>)[key] ?? key

const validate = (raw: unknown): PeopleImportInput => {
  const r = new InputReader(raw)
  const content = r.text('content', { required: true, max: MAX_CONTENT }) ?? ''
  const balanceDate = r.text('balanceDate', { required: true, max: 10 }) ?? ''
  if (balanceDate && !isDate(balanceDate)) r.issues.push({ path: 'balanceDate', message: __('geçerli bir tarih değil') })
  const createMissing = r.bool('createMissing') ?? false
  r.done()
  return { content, balanceDate, createMissing }
}

export function peopleImportHandlers(t: StaffTables, commands: () => CommandBus) {
  async function check(input: PeopleImportInput, ctx: Pick<HandlerContext, 'crypto'>): Promise<Checked> {
    const table = readPeopleTable(input.content)
    const none = { plans: [], departments: [], positions: [] }
    if (table.missing.includes('empty')) return { ...none, problem: __('Tabloda personel satırı yok. Başlık satırıyla birlikte yapıştırın.') }
    if (table.missing.length) return { ...none, problem: __('Şu sütunlar bulunamadı: {columns}.', { columns: table.missing.map(columnName).join(', ') }) }
    if (table.rows.length > MAX_ROWS) return { ...none, problem: __('Bir seferde en çok {max} kişi aktarılır.', { max: MAX_ROWS }) }
    const [departments, positions, employees, identities] = await Promise.all([t.departments.find({}), t.positions.find({}), t.employees.find({}), t.employeeIdentities.find({})])
    const known = (rows: ReadonlyArray<{ code: string; name: string }>) => new Set(rows.flatMap((x) => [sameName(x.code), sameName(x.name)]))
    const [departmentNames, positionNames] = [known(departments), known(positions)]
    const taken = new Set(identities.map((x) => x.national_id_index).filter(Boolean))
    const working = new Map<string, number>()
    for (const e of employees) if (e.stage !== 'terminated') working.set(sameName(e.name), (working.get(sameName(e.name)) ?? 0) + 1)
    const listed = new Map<string, number>()
    for (const { cells } of table.rows) listed.set(sameName(cells.name), (listed.get(sameName(cells.name)) ?? 0) + 1)
    const births = new Set(employees.map((e) => `${sameName(e.name)}:${e.birth_date}`))
    const seen = new Set<string>()
    const missing = { departments: new Map<string, string>(), positions: new Map<string, string>() }

    const plans = table.rows.map((row): Plan => {
      const c = row.cells
      const [birth, start, iban] = [readDate(c.birth), readDate(c.start), normalizeIban(c.iban)]
      const leave = c.leave ? readDays(c.leave) : undefined
      const issues: string[] = []
      const bad = (column: string, value: string) => issues.push(__('{column} okunamadı: "{value}"', { column, value }))
      if (!c.first || !c.last) issues.push(__('ad ve soyad gerekli'))
      if (!birth) bad(__('doğum tarihi'), c.birth)
      if (!start) bad(__('işe giriş tarihi'), c.start)
      if (c.nationalId && !isValidTckn(c.nationalId)) issues.push(__('TCKN geçerli değil'))
      if (c.iban && !isValidIban(iban)) issues.push(__('IBAN geçerli değil'))
      if (c.leave && leave === undefined) bad(__('kalan izin'), c.leave)
      if (readGender(c.gender) === null) bad(__('cinsiyet'), c.gender)
      if (readMarital(c.marital) === null) bad(__('medeni durum'), c.marital)
      if (readWorkType(c.workType) === null) bad(__('çalışma şekli'), c.workType)
      if (c.children && !/^\d{1,2}$/.test(c.children)) bad(__('çocuk sayısı'), c.children)
      for (const [value, names, label, open] of [[c.department, departmentNames, __('departman'), missing.departments], [c.position, positionNames, __('pozisyon'), missing.positions]] as const) {
        if (!value) issues.push(__('{column} boş', { column: label }))
        else if (!names.has(sameName(value))) {
          open.set(sameName(value), value)
          if (!input.createMissing) issues.push(__('{column} kayıtlı değil: {value}', { column: label, value }))
        }
      }
      if (c.nationalId && isValidTckn(c.nationalId)) {
        if (taken.has(ctx.crypto.blindIndex(c.nationalId, 'employee_identities.national_id'))) issues.push(__('bu TCKN ile kayıtlı personel var'))
        if (seen.has(c.nationalId)) issues.push(__('bu TCKN listede iki kez geçiyor'))
        seen.add(c.nationalId)
      }
      const person = `${sameName(c.name)}:${birth}`
      if (births.has(person)) issues.push(__('aynı ad ve doğum tarihiyle kayıtlı personel var'))
      if (seen.has(person)) issues.push(__('aynı kişi listede iki kez geçiyor'))
      seen.add(person)
      if (c.manager) {
        const found = (working.get(sameName(c.manager)) ?? 0) + (listed.get(sameName(c.manager)) ?? 0)
        if (found !== 1) issues.push(found ? __('bu adda birden çok yönetici var: {name}', { name: c.manager }) : __('yönetici bulunamadı: {name}', { name: c.manager }))
        else if (sameName(c.manager) === sameName(c.name)) issues.push(__('personel kendi yöneticisi olamaz'))
      }
      return { row, birth: birth ?? '', start: start ?? '', iban, leave, problem: issues.join('; ') }
    })
    return { problem: '', plans, departments: [...missing.departments.values()], positions: [...missing.positions.values()] }
  }

  const preview: QueryHandlerRegistration<PeopleImportInput, PeopleImportPreviewDto> = {
    query: PreviewPeopleImport,
    access: IMPORT,
    validate,
    async handle(input, ctx) {
      const c = await check(input, ctx)
      return {
        problem: c.problem,
        problemCount: c.plans.filter((p) => p.problem).length,
        newDepartments: input.createMissing ? c.departments : [],
        newPositions: input.createMissing ? c.positions : [],
        rows: c.plans.map(({ row, birth, start, leave, problem }): PeopleImportRowDto => ({
          line: row.line, name: row.cells.name, nationalId: mask(row.cells.nationalId, 2), birthDate: birth, startDate: start, department: row.cells.department, position: row.cells.position, manager: row.cells.manager, leave: leave ?? '', problem,
        })),
      }
    },
  }

  /** Açılacak kaydın kodu: adın ilk harfleri, kullanılıyorsa sıra numarası eklenir. */
  function codes(rows: ReadonlyArray<{ code: string }>) {
    const used = new Set(rows.map((r) => r.code))
    return (name: string): string => {
      const base = sameName(name).replace(/[^a-z0-9]/g, '').slice(0, 12).toUpperCase() || 'X'
      let code = base
      for (let n = 2; used.has(code); n++) code = `${base}-${n}`
      used.add(code)
      return code
    }
  }

  const run: CommandHandlerRegistration<PeopleImportInput, { imported: number }> = {
    command: ImportPeople,
    access: IMPORT,
    validate,
    async handle(input, ctx) {
      const c = await check(input, ctx)
      const bad = c.plans.filter((p) => p.problem).length
      if (c.problem) throw new ValidationError(c.problem, [])
      if (bad) throw new ValidationError(__('{count} satırda sorun var; düzeltip yeniden denetleyin.', { count: bad }), [])
      const type = await annualType(t)
      if (!type && c.plans.some((p) => p.leave !== undefined)) throw new ValidationError(__('Kalan izin aktarmak için önce yıllık izin türünü açın.'), [])
      const bus = commands()
      const departmentCode = codes(await t.departments.find({}))
      for (const name of c.departments) await bus.dispatch(CreateDepartment, { code: departmentCode(name), name, isActive: true })
      const positionCode = codes(await t.positions.find({}))
      for (const name of c.positions) await bus.dispatch(CreatePosition, { code: positionCode(name), name, isActive: true })
      const index = (rows: ReadonlyArray<{ id: string; code: string; name: string }>) => new Map(rows.flatMap((x) => [[sameName(x.code), x.id], [sameName(x.name), x.id]] as const))
      const [departments, positions] = [index(await t.departments.find({})), index(await t.positions.find({}))]

      // Yönetici listede sonra gelebilir: önce herkesin kartı, sonra istihdamlar açılır.
      const ids = new Map((await t.employees.find({})).filter((e) => e.stage !== 'terminated').map((e) => [sameName(e.name), e.id]))
      const created = new Map<Plan, string>()
      for (const p of c.plans) await at(p, async () => {
        const v = p.row.cells
        const [gender, maritalStatus] = [readGender(v.gender), readMarital(v.marital)]
        const employee = await bus.dispatch(CreateEmployee, {
          firstName: v.first, lastName: v.last, birthDate: p.birth, email: v.email, phone: v.phone, address: v.address, ...(gender ? { gender } : {}), ...(maritalStatus ? { maritalStatus } : {}), ...(v.children ? { childrenCount: Number(v.children) } : {}),
        })
        if (v.nationalId || p.iban) await bus.dispatch(UpdateEmployeeIdentity, { employeeId: employee.id, version: 0, nationalId: v.nationalId, iban: p.iban })
        created.set(p, employee.id)
        ids.set(sameName(v.name), employee.id)
      })
      for (const p of c.plans) await at(p, async () => {
        const v = p.row.cells
        const employeeId = created.get(p)!
        const job = await bus.dispatch(CreateEmployment, {
          employeeId, startDate: p.start, departmentId: departments.get(sameName(v.department))!, positionId: positions.get(sameName(v.position))!, contractType: 'indefinite', workType: readWorkType(v.workType) ?? 'full', sgkNo: v.sgkNo, ...(v.manager ? { managerId: ids.get(sameName(v.manager))! } : {}),
        })
        // Gelecekte başlayacak kişi "Hazırlık" durumunda kalır.
        if (p.start <= localDate(ctx.now())) await bus.dispatch(StartEmployment, { id: job.id, version: job.version })
        if (p.leave !== undefined && type) await carryOver(ctx, employeeId, type.id, p.leave, input.balanceDate)
      })
      return { imported: c.plans.length }
    },
  }

  /** Kalan izin esastır: bugüne dek kıdemden yazılan haklarla farkı devir satırı olur; eksi satır önceden kullanılan izindir. */
  async function carryOver(ctx: HandlerContext, employeeId: string, typeId: string, left: string, on: string) {
    const granted = (await t.leaveEntitlements.find({ employee_id: employeeId, type_id: typeId })).filter((e) => e.granted_on <= on)
    const difference = days(left).subtract(sumDays(granted.map((e) => e.days)))
    if (difference.isZero()) return
    const now = ctx.now().toISOString()
    await t.leaveEntitlements.insert({
      id: ctx.newId(), company_id: ctx.companyId!, employee_id: employeeId, type_id: typeId, granted_on: on, days: daysText(difference), source: 'carryover', seniority_year: null, notes: sourceText('Önceki programdan devir; kalan {days} gün', { days: daysText(days(left)) }), version: 1, created_at: now, updated_at: now,
    })
  }
  return { queries: [preview], commands: [run] }
}

/** Komutun hatasına satır numarasını ekler. */
async function at(p: Plan, work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (error) {
    if (error instanceof ValidationError) throw new ValidationError(__('{line}. satır ({name}): {message}', { line: p.row.line, name: p.row.cells.name, message: error.issues[0]?.message ?? error.message }), [])
    throw error
  }
}
