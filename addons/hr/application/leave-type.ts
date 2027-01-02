/**
 * İzin türleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateLeaveType,
  DeleteLeaveType,
  GetLeaveType,
  ListLeaveTypes,
  UpdateLeaveType,
  DefaultLeaveTypes,
  LoadDefaultLeaveTypes,
  type LeaveTypeDto,
  type LeaveTypeInput,
} from '../contracts/index.ts'

export type LeaveTypeRow = {
  id: string
  company_id: string
  code: string
  name: string
  is_paid: number
  affects_annual: number
  requires_document: number
  calendar_days: number
  max_days: number | null
  sgk_report: number
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.leave-type.read' } as const
const CREATE = { permission: 'hr.leave-type.create' } as const
const UPDATE = { permission: 'hr.leave-type.update' } as const
const DELETE = { permission: 'hr.leave-type.delete' } as const
const RESOURCE = 'hr.leave-type'
const CODE = /^[A-Z0-9_-]+$/

export function toLeaveType(r: LeaveTypeRow): LeaveTypeDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    isPaid: r.is_paid === 1,
    affectsAnnual: r.affects_annual === 1,
    requiresDocument: r.requires_document === 1,
    calendarDays: r.calendar_days === 1,
    maxDays: r.max_days,
    sgkReport: r.sgk_report === 1,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readLeaveTypeInput(r: InputReader): LeaveTypeInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const isPaid = r.bool('isPaid') ?? false
  const affectsAnnual = r.bool('affectsAnnual') ?? false
  const requiresDocument = r.bool('requiresDocument') ?? false
  const calendarDays = r.bool('calendarDays') ?? false
  const maxDays = r.int('maxDays', { min: 0 })
  const sgkReport = r.bool('sgkReport') ?? false
  const isActive = r.bool('isActive') ?? true
  return {
    code,
    name,
    isPaid,
    affectsAnnual,
    requiresDocument,
    calendarDays,
    ...(maxDays !== undefined ? { maxDays } : {}),
    sgkReport,
    isActive,
  }
}

const columnsOf = (input: LeaveTypeInput) => ({
    code: input.code,
    name: input.name,
    is_paid: input.isPaid ? 1 : 0,
    affects_annual: input.affectsAnnual ? 1 : 0,
    requires_document: input.requiresDocument ? 1 : 0,
    calendar_days: input.calendarDays ? 1 : 0,
    max_days: input.maxDays ?? null,
    sgk_report: input.sgkReport ? 1 : 0,
    is_active: input.isActive ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<LeaveTypeRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function leaveTypeQueryHandlers(table: ScopedTable<LeaveTypeRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, LeaveTypeDto[]> = {
    query: ListLeaveTypes,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toLeaveType)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, LeaveTypeDto> = {
    query: GetLeaveType,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('İzin türü bulunamadı.'))
      return toLeaveType(row)
    },
  }
  return [list, get]
}

export function leaveTypeCommandHandlers(table: ScopedTable<LeaveTypeRow>) {
  const create: CommandHandlerRegistration<LeaveTypeInput, LeaveTypeDto> = {
    command: CreateLeaveType,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readLeaveTypeInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: LeaveTypeRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toLeaveType(row)
    },
  }

  const update: CommandHandlerRegistration<LeaveTypeInput & { id: string; version: number }, LeaveTypeDto> = {
    command: UpdateLeaveType,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readLeaveTypeInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İzin türü bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toLeaveType({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteLeaveType,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('İzin türü bulunamadı.'))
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

  const loadDefaults: CommandHandlerRegistration<Record<string, never>, { added: number }> = {
    command: LoadDefaultLeaveTypes,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultLeaveTypes) {
        if (await table.findOne({ code: seed.code })) continue
        const now = ctx.now().toISOString()
        const id = ctx.newId()
        await table.insert({
          id,
          company_id: ctx.companyId!,
          ...columnsOf(seed),
          version: 1,
          created_at: now,
          updated_at: now,
        })
        ctx.audit.resource(RESOURCE, id)
        added++
      }
      return { added }
    },
  }

  return [create, update, remove, loadDefaults]
}
