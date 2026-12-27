/**
 * Personeller: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  localDate,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateEmployee,
  DeleteEmployee,
  GetEmployee,
  ListEmployees,
  UpdateEmployee,
  PageEmployees,
  type EmployeeStage,
  type EmployeeGender,
  type EmployeeMaritalStatus,
  type EmployeeDto,
  type EmployeeInput,
} from '../contracts/index.ts'
import { isDate } from '../domain/leave.ts'
import { visibleEmployee, employeeScope } from './people.ts'
import type { EmployeeIdentityRow, EmployeeRow, PeopleTables } from './rows.ts'

export type { EmployeeRow } from './rows.ts'

const READ = { permission: 'hr.employee.read' } as const
const CREATE = { permission: 'hr.employee.create' } as const
const UPDATE = { permission: 'hr.employee.update' } as const
const DELETE = { permission: 'hr.employee.delete' } as const
const RESOURCE = 'hr.employee'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const EmployeeSequence = translated({
  code: RESOURCE,
  pattern: 'PR-{SEQ:5}',
  reset: 'never',
  label: 'Personel',
} as const)
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toEmployee(r: EmployeeRow): EmployeeDto {
  return {
    id: r.id,
    number: r.number,
    name: r.name,
    firstName: r.first_name,
    lastName: r.last_name,
    stage: r.stage as EmployeeStage | null,
    departmentId: r.department_id,
    positionId: r.position_id,
    managerId: r.manager_id,
    hiredOn: r.hired_on,
    leftOn: r.left_on,
    birthDate: r.birth_date,
    gender: r.gender as EmployeeGender | null,
    maritalStatus: r.marital_status as EmployeeMaritalStatus | null,
    childrenCount: r.children_count,
    email: r.email,
    phone: r.phone,
    address: r.address,
    emergencyName: r.emergency_name,
    emergencyPhone: r.emergency_phone,
    userId: r.user_id,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readEmployeeInput(r: InputReader): EmployeeInput {
  const firstName = r.text('firstName', { required: true, max: 200 }) ?? ''
  const lastName = r.text('lastName', { required: true, max: 200 }) ?? ''
  const birthDate = r.text('birthDate', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const gender = r.text('gender', { pattern: /^(female|male)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const maritalStatus = r.text('maritalStatus', { pattern: /^(single|married)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const childrenCount = r.int('childrenCount', { min: 0 })
  const email = r.text('email', { max: 200 }) ?? ''
  const phone = r.text('phone', { max: 200 }) ?? ''
  const address = r.text('address', { max: 2000 }) ?? ''
  const emergencyName = r.text('emergencyName', { max: 200 }) ?? ''
  const emergencyPhone = r.text('emergencyPhone', { max: 200 }) ?? ''
  const userId = r.text('userId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    firstName,
    lastName,
    birthDate: birthDate as string,
    ...(gender !== undefined ? { gender: gender as EmployeeGender } : {}),
    ...(maritalStatus !== undefined ? { maritalStatus: maritalStatus as EmployeeMaritalStatus } : {}),
    ...(childrenCount !== undefined ? { childrenCount } : {}),
    email,
    phone,
    address,
    emergencyName,
    emergencyPhone,
    ...(userId !== undefined ? { userId } : {}),
    notes,
  }
}

const columnsOf = (input: EmployeeInput) => ({
    name: `${input.firstName} ${input.lastName}`,
    first_name: input.firstName,
    last_name: input.lastName,
    birth_date: input.birthDate,
    gender: input.gender ?? null,
    marital_status: input.maritalStatus ?? null,
    children_count: input.childrenCount ?? null,
    email: input.email ?? '',
    phone: input.phone ?? '',
    address: input.address ?? '',
    emergency_name: input.emergencyName ?? '',
    emergency_phone: input.emergencyPhone ?? '',
    user_id: input.userId ?? null,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends EmployeeInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/employee-refs.ts). */
export interface EmployeeRefs {
  userId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: EmployeeRefs, input: EmployeeInput, before?: EmployeeRow, me?: string | null) {
  const links = [
    { path: 'userId', value: input.userId, old: before?.user_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.userId(id)) },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Geçmişte görünen alan farkı */
export const employeeChanges = (before: EmployeeRow, after: EmployeeRow) =>
  auditDiff({ ...toEmployee(before) }, { ...toEmployee(after) }, ['name', 'firstName', 'lastName', 'stage', 'departmentId', 'positionId', 'managerId', 'hiredOn', 'leftOn', 'birthDate', 'gender', 'maritalStatus', 'childrenCount', 'email', 'phone', 'address', 'emergencyName', 'emergencyPhone', 'userId', 'notes'])

/** Doğum tarihi geçmiştedir; bir kullanıcı tek personele bağlanır (yönetici kuralı kullanıcıdan personele gider). */
async function assertRules(table: ScopedTable<EmployeeRow>, ctx: HandlerContext, input: EmployeeInput, selfId?: string) {
  if (!isDate(input.birthDate) || input.birthDate >= localDate(ctx.now())) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'birthDate', message: __('bugünden önce geçerli bir tarih olmalı') }])
  const linked = input.userId ? await table.findOne({ user_id: input.userId }) : undefined
  if (linked && linked.id !== selfId) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'userId', message: __('bu kullanıcı {number} · {name} kaydına bağlı', { number: linked.number, name: linked.name }) }])
}

export function employeeQueryHandlers(t: PeopleTables) {
  const table = t.employees
  const list: QueryHandlerRegistration<Record<string, never>, EmployeeDto[]> = {
    query: ListEmployees,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleEmployee(ctx, t)).map(toEmployee)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<EmployeeDto>> = {
    query: PageEmployees,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await employeeScope(ctx, t)], views: { mine: [{ user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', name: 'name', departmentId: 'department_id', positionId: 'position_id' }
      )
      return { ...found, rows: found.rows.map(toEmployee) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, EmployeeDto> = {
    query: GetEmployee,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleEmployee(ctx, t))(row)) throw new NotFoundError(__('Personel bulunamadı.'))
      return toEmployee(row)
    },
  }
  return [list, page, get]
}

export function employeeCommandHandlers(t: PeopleTables & { readonly employeeIdentities: ScopedTable<EmployeeIdentityRow> }, refs: EmployeeRefs) {
  const table = t.employees
  const create: CommandHandlerRegistration<EmployeeInput, EmployeeDto> = {
    command: CreateEmployee,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readEmployeeInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRules(table, ctx, input)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: EmployeeRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(EmployeeSequence.code),
        ...columnsOf(input),
        // Durum, departman ve yönetici istihdam döneminden gelir (application/employment.ts).
        stage: 'candidate',
        department_id: null,
        position_id: null,
        manager_id: null,
        hired_on: null,
        left_on: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toEmployee(row)
    },
  }

  const update: CommandHandlerRegistration<EmployeeInput & { id: string; version: number }, EmployeeDto> = {
    command: UpdateEmployee,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readEmployeeInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleEmployee(ctx, t))(before)) throw new NotFoundError(__('Personel bulunamadı.'))
      await assertRules(table, ctx, input, before.id)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: EmployeeRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, employeeChanges(before, after))
      return toEmployee(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteEmployee,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleEmployee(ctx, t))(row)) throw new NotFoundError(__('Personel bulunamadı.'))
      try {
        await t.employeeIdentities.delete({ employee_id: row.id })
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
