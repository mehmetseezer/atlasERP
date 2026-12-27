/**
 * Resmî tatiller: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateHoliday,
  DeleteHoliday,
  GetHoliday,
  ListHolidays,
  UpdateHoliday,
  DefaultHolidays,
  LoadDefaultHolidays,
  type HolidayDto,
  type HolidayInput,
} from '../contracts/index.ts'

export type HolidayRow = {
  id: string
  company_id: string
  code: string
  name: string
  date: string
  half_day: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.holiday.read' } as const
const CREATE = { permission: 'hr.holiday.create' } as const
const UPDATE = { permission: 'hr.holiday.update' } as const
const DELETE = { permission: 'hr.holiday.delete' } as const
const RESOURCE = 'hr.holiday'
const CODE = /^[A-Z0-9_-]+$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toHoliday(r: HolidayRow): HolidayDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    date: r.date,
    halfDay: r.half_day === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readHolidayInput(r: InputReader): HolidayInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const date = r.text('date', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const halfDay = r.bool('halfDay') ?? false
  return {
    code,
    name,
    date: date as string,
    halfDay,
  }
}

const columnsOf = (input: HolidayInput) => ({
    code: input.code,
    name: input.name,
    date: input.date,
    half_day: input.halfDay ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<HolidayRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function holidayQueryHandlers(table: ScopedTable<HolidayRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, HolidayDto[]> = {
    query: ListHolidays,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toHoliday)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, HolidayDto> = {
    query: GetHoliday,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Resmî tatil bulunamadı.'))
      return toHoliday(row)
    },
  }
  return [list, get]
}

export function holidayCommandHandlers(table: ScopedTable<HolidayRow>) {
  const create: CommandHandlerRegistration<HolidayInput, HolidayDto> = {
    command: CreateHoliday,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readHolidayInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: HolidayRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toHoliday(row)
    },
  }

  const update: CommandHandlerRegistration<HolidayInput & { id: string; version: number }, HolidayDto> = {
    command: UpdateHoliday,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readHolidayInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Resmî tatil bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toHoliday({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteHoliday,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Resmî tatil bulunamadı.'))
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
    command: LoadDefaultHolidays,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultHolidays) {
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
