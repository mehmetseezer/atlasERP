/**
 * Vardiyalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  TEXT_FORMATS,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateShift,
  DeleteShift,
  GetShift,
  ListShifts,
  UpdateShift,
  DefaultShifts,
  LoadDefaultShifts,
  type ShiftDto,
  type ShiftInput,
} from '../contracts/index.ts'
import { shiftProblems } from '../domain/shift.ts'

export type ShiftRow = {
  id: string
  company_id: string
  code: string
  name: string
  start_time: string
  end_time: string
  break_minutes: number
  monday: number
  tuesday: number
  wednesday: number
  thursday: number
  friday: number
  saturday: number
  sunday: number
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.shift.read' } as const
const CREATE = { permission: 'hr.shift.create' } as const
const UPDATE = { permission: 'hr.shift.update' } as const
const DELETE = { permission: 'hr.shift.delete' } as const
const RESOURCE = 'hr.shift'
const CODE = /^[A-Z0-9_-]+$/

export function toShift(r: ShiftRow): ShiftDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    startTime: r.start_time,
    endTime: r.end_time,
    breakMinutes: r.break_minutes,
    monday: r.monday === 1,
    tuesday: r.tuesday === 1,
    wednesday: r.wednesday === 1,
    thursday: r.thursday === 1,
    friday: r.friday === 1,
    saturday: r.saturday === 1,
    sunday: r.sunday === 1,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readShiftInput(r: InputReader): ShiftInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const startTime = r.text('startTime', { required: true, max: 200, pattern: TEXT_FORMATS.time.pattern, patternMessage: TEXT_FORMATS.time.message }) ?? ''
  const endTime = r.text('endTime', { required: true, max: 200, pattern: TEXT_FORMATS.time.pattern, patternMessage: TEXT_FORMATS.time.message }) ?? ''
  const breakMinutes = r.int('breakMinutes', { required: true, min: 0, max: 480 })
  const monday = r.bool('monday') ?? true
  const tuesday = r.bool('tuesday') ?? true
  const wednesday = r.bool('wednesday') ?? true
  const thursday = r.bool('thursday') ?? true
  const friday = r.bool('friday') ?? true
  const saturday = r.bool('saturday') ?? false
  const sunday = r.bool('sunday') ?? false
  const active = r.bool('active') ?? true
  r.issues.push(...(TEXT_FORMATS.time.pattern.test(startTime) && TEXT_FORMATS.time.pattern.test(endTime) ? shiftProblems({ startTime, endTime, breakMinutes: breakMinutes ?? 0, days: [monday, tuesday, wednesday, thursday, friday, saturday, sunday] }) : []))
  return {
    code,
    name,
    startTime,
    endTime,
    breakMinutes: breakMinutes as number,
    monday,
    tuesday,
    wednesday,
    thursday,
    friday,
    saturday,
    sunday,
    active,
  }
}

const columnsOf = (input: ShiftInput) => ({
    code: input.code,
    name: input.name,
    start_time: input.startTime,
    end_time: input.endTime,
    break_minutes: input.breakMinutes,
    monday: input.monday ? 1 : 0,
    tuesday: input.tuesday ? 1 : 0,
    wednesday: input.wednesday ? 1 : 0,
    thursday: input.thursday ? 1 : 0,
    friday: input.friday ? 1 : 0,
    saturday: input.saturday ? 1 : 0,
    sunday: input.sunday ? 1 : 0,
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<ShiftRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function shiftQueryHandlers(table: ScopedTable<ShiftRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ShiftDto[]> = {
    query: ListShifts,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toShift)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ShiftDto> = {
    query: GetShift,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Vardiya bulunamadı.'))
      return toShift(row)
    },
  }
  return [list, get]
}

export function shiftCommandHandlers(table: ScopedTable<ShiftRow>) {
  const create: CommandHandlerRegistration<ShiftInput, ShiftDto> = {
    command: CreateShift,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readShiftInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: ShiftRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toShift(row)
    },
  }

  const update: CommandHandlerRegistration<ShiftInput & { id: string; version: number }, ShiftDto> = {
    command: UpdateShift,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readShiftInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Vardiya bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toShift({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteShift,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Vardiya bulunamadı.'))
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
    command: LoadDefaultShifts,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultShifts) {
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
