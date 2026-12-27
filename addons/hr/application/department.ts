/**
 * Departmanlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateDepartment,
  DeleteDepartment,
  GetDepartment,
  ListDepartments,
  UpdateDepartment,
  type DepartmentDto,
  type DepartmentInput,
} from '../contracts/index.ts'

export type DepartmentRow = {
  id: string
  company_id: string
  code: string
  name: string
  parent_id: string | null
  manager_id: string | null
  cost_center: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.department.read' } as const
const CREATE = { permission: 'hr.department.create' } as const
const UPDATE = { permission: 'hr.department.update' } as const
const DELETE = { permission: 'hr.department.delete' } as const
const RESOURCE = 'hr.department'
const CODE = /^[A-Z0-9_-]+$/

export function toDepartment(r: DepartmentRow): DepartmentDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    parentId: r.parent_id,
    managerId: r.manager_id,
    costCenter: r.cost_center,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readDepartmentInput(r: InputReader): DepartmentInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const parentId = r.text('parentId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const managerId = r.text('managerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const costCenter = r.text('costCenter', { max: 200 }) ?? ''
  const isActive = r.bool('isActive') ?? true
  return {
    code,
    name,
    ...(parentId !== undefined ? { parentId } : {}),
    ...(managerId !== undefined ? { managerId } : {}),
    costCenter,
    isActive,
  }
}

const columnsOf = (input: DepartmentInput) => ({
    code: input.code,
    name: input.name,
    parent_id: input.parentId ?? null,
    manager_id: input.managerId ?? null,
    cost_center: input.costCenter ?? '',
    is_active: input.isActive ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<DepartmentRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/department-refs.ts). */
export interface DepartmentRefs {
  parentId(id: string): Promise<unknown>
  managerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: DepartmentRefs, input: DepartmentInput, before?: DepartmentRow) {
  const links = [
    { path: 'parentId', value: input.parentId, old: before?.parent_id, find: refs.parentId },
    { path: 'managerId', value: input.managerId, old: before?.manager_id, find: refs.managerId },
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

/** Üst departman zinciri kendine dönmez. */
async function assertNoCycle(table: ScopedTable<DepartmentRow>, id: string, parentId: string | undefined) {
  const seen = new Set<string>()
  for (let at = parentId; at && !seen.has(at); at = (await table.findOne({ id: at }))?.parent_id ?? undefined) {
    if (at === id) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'parentId', message: __('bu departman zaten bu kaydın altında') }])
    seen.add(at)
  }
}

export function departmentQueryHandlers(table: ScopedTable<DepartmentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, DepartmentDto[]> = {
    query: ListDepartments,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toDepartment)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, DepartmentDto> = {
    query: GetDepartment,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Departman bulunamadı.'))
      return toDepartment(row)
    },
  }
  return [list, get]
}

export function departmentCommandHandlers(table: ScopedTable<DepartmentRow>, refs: DepartmentRefs) {
  const create: CommandHandlerRegistration<DepartmentInput, DepartmentDto> = {
    command: CreateDepartment,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readDepartmentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: DepartmentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toDepartment(row)
    },
  }

  const update: CommandHandlerRegistration<DepartmentInput & { id: string; version: number }, DepartmentDto> = {
    command: UpdateDepartment,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readDepartmentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Departman bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      if (input.parentId === before.id)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'parentId', message: __('kayıt kendisine bağlanamaz') }])
      await assertRefs(refs, input, before)
      await assertNoCycle(table, before.id, input.parentId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toDepartment({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteDepartment,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Departman bulunamadı.'))
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
