/**
 * Pozisyonlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreatePosition,
  DeletePosition,
  GetPosition,
  ListPositions,
  UpdatePosition,
  type PositionDto,
  type PositionInput,
} from '../contracts/index.ts'

export type PositionRow = {
  id: string
  company_id: string
  code: string
  name: string
  department_id: string | null
  headcount: number | null
  grade: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.position.read' } as const
const CREATE = { permission: 'hr.position.create' } as const
const UPDATE = { permission: 'hr.position.update' } as const
const DELETE = { permission: 'hr.position.delete' } as const
const RESOURCE = 'hr.position'
const CODE = /^[A-Z0-9_-]+$/

export function toPosition(r: PositionRow): PositionDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    departmentId: r.department_id,
    headcount: r.headcount,
    grade: r.grade,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readPositionInput(r: InputReader): PositionInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const departmentId = r.text('departmentId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const headcount = r.int('headcount', { min: 0 })
  const grade = r.text('grade', { max: 200 }) ?? ''
  const isActive = r.bool('isActive') ?? true
  return {
    code,
    name,
    ...(departmentId !== undefined ? { departmentId } : {}),
    ...(headcount !== undefined ? { headcount } : {}),
    grade,
    isActive,
  }
}

const columnsOf = (input: PositionInput) => ({
    code: input.code,
    name: input.name,
    department_id: input.departmentId ?? null,
    headcount: input.headcount ?? null,
    grade: input.grade ?? '',
    is_active: input.isActive ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<PositionRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/position-refs.ts). */
export interface PositionRefs {
  departmentId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: PositionRefs, input: PositionInput, before?: PositionRow) {
  const links = [
    { path: 'departmentId', value: input.departmentId, old: before?.department_id, find: refs.departmentId },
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

export function positionQueryHandlers(table: ScopedTable<PositionRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, PositionDto[]> = {
    query: ListPositions,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toPosition)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PositionDto> = {
    query: GetPosition,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Pozisyon bulunamadı.'))
      return toPosition(row)
    },
  }
  return [list, get]
}

export function positionCommandHandlers(table: ScopedTable<PositionRow>, refs: PositionRefs) {
  const create: CommandHandlerRegistration<PositionInput, PositionDto> = {
    command: CreatePosition,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readPositionInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: PositionRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toPosition(row)
    },
  }

  const update: CommandHandlerRegistration<PositionInput & { id: string; version: number }, PositionDto> = {
    command: UpdatePosition,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readPositionInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Pozisyon bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toPosition({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePosition,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Pozisyon bulunamadı.'))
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
