/**
 * Düzenli işler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateSchedule,
  DeleteSchedule,
  GetSchedule,
  ListSchedules,
  PageSchedules,
  UpdateSchedule,
  type ScheduleDto,
  type ScheduleInput,
} from '../contracts/index.ts'

export type ScheduleRow = {
  id: string
  company_id: string
  name: string
  order_id: string
  mon: number
  tue: number
  wed: number
  thu: number
  fri: number
  sat: number
  sun: number
  lead_days: number
  starts_on: string
  ends_on: string | null
  active: number
  opened_until: string | null
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.schedule.read' } as const
const CREATE = { permission: 'logistics.schedule.create' } as const
const UPDATE = { permission: 'logistics.schedule.update' } as const
const DELETE = { permission: 'logistics.schedule.delete' } as const
const RESOURCE = 'logistics.schedule'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toSchedule(r: ScheduleRow): ScheduleDto {
  return {
    id: r.id,
    name: r.name,
    orderId: r.order_id,
    mon: r.mon === 1,
    tue: r.tue === 1,
    wed: r.wed === 1,
    thu: r.thu === 1,
    fri: r.fri === 1,
    sat: r.sat === 1,
    sun: r.sun === 1,
    leadDays: r.lead_days,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    active: r.active === 1,
    openedUntil: r.opened_until,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readScheduleInput(r: InputReader): ScheduleInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const orderId = r.text('orderId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const mon = r.bool('mon') ?? false
  const tue = r.bool('tue') ?? false
  const wed = r.bool('wed') ?? false
  const thu = r.bool('thu') ?? false
  const fri = r.bool('fri') ?? false
  const sat = r.bool('sat') ?? false
  const sun = r.bool('sun') ?? false
  const leadDays = r.int('leadDays', { required: true, min: 0, max: 14 })
  const startsOn = r.text('startsOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const endsOn = r.text('endsOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const active = r.bool('active') ?? true
  if (![mon, tue, wed, thu, fri, sat, sun].some(Boolean)) r.issues.push({ path: 'mon', message: __('en az bir gün seçin') })
  if (startsOn && endsOn && endsOn < startsOn) r.issues.push({ path: 'endsOn', message: __('ilk yükleme gününden önce olamaz') })
  return {
    name,
    orderId: orderId as string,
    mon,
    tue,
    wed,
    thu,
    fri,
    sat,
    sun,
    leadDays: leadDays as number,
    startsOn: startsOn as string,
    ...(endsOn !== undefined ? { endsOn } : {}),
    active,
  }
}

const columnsOf = (input: ScheduleInput) => ({
    name: input.name,
    order_id: input.orderId,
    mon: input.mon ? 1 : 0,
    tue: input.tue ? 1 : 0,
    wed: input.wed ? 1 : 0,
    thu: input.thu ? 1 : 0,
    fri: input.fri ? 1 : 0,
    sat: input.sat ? 1 : 0,
    sun: input.sun ? 1 : 0,
    lead_days: input.leadDays,
    starts_on: input.startsOn,
    ends_on: input.endsOn ?? null,
    active: input.active ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/schedule-refs.ts). */
export interface ScheduleRefs {
  orderId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ScheduleRefs, input: ScheduleInput, before?: ScheduleRow) {
  const links = [
    { path: 'orderId', value: input.orderId, old: before?.order_id, find: refs.orderId },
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

export function scheduleQueryHandlers(table: ScopedTable<ScheduleRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ScheduleDto[]> = {
    query: ListSchedules,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toSchedule)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ScheduleDto>> = {
    query: PageSchedules,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', orderId: 'order_id' }
      )
      return { ...found, rows: found.rows.map(toSchedule) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ScheduleDto> = {
    query: GetSchedule,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Düzenli iş bulunamadı.'))
      return toSchedule(row)
    },
  }
  return [list, page, get]
}

export function scheduleCommandHandlers(table: ScopedTable<ScheduleRow>, refs: ScheduleRefs) {
  const create: CommandHandlerRegistration<ScheduleInput, ScheduleDto> = {
    command: CreateSchedule,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readScheduleInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: ScheduleRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        opened_until: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toSchedule(row)
    },
  }

  const update: CommandHandlerRegistration<ScheduleInput & { id: string; version: number }, ScheduleDto> = {
    command: UpdateSchedule,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readScheduleInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Düzenli iş bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toSchedule({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSchedule,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Düzenli iş bulunamadı.'))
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
