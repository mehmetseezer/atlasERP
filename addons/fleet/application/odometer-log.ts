/**
 * Km okumaları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  matchesAny,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateOdometerLog,
  DeleteOdometerLog,
  GetOdometerLog,
  ListOdometerLogs,
  PageOdometerLogs,
  UpdateOdometerLog,
  type OdometerLogSource,
  type OdometerLogDto,
  type OdometerLogInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type OdometerLogRow = {
  id: string
  company_id: string
  vehicle_id: string
  driver_user_id: string | null
  read_on: string
  value: number
  replaced: number
  total_km: number | null
  source: string | null
  source_id: string
  note: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.odometer-log.read' } as const
const CREATE = { permission: 'fleet.odometer-log.create' } as const
const UPDATE = { permission: 'fleet.odometer-log.update' } as const
const DELETE = { permission: 'fleet.odometer-log.delete' } as const
const RESOURCE = 'fleet.odometer-log'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toOdometerLog(r: OdometerLogRow): OdometerLogDto {
  return {
    id: r.id,
    vehicleId: r.vehicle_id,
    driverUserId: r.driver_user_id,
    readOn: r.read_on,
    value: r.value,
    replaced: r.replaced === 1,
    totalKm: r.total_km,
    source: r.source as OdometerLogSource | null,
    sourceId: r.source_id,
    note: r.note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readOdometerLogInput(r: InputReader): OdometerLogInput {
  const vehicleId = r.text('vehicleId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const readOn = r.text('readOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const value = r.int('value', { required: true, min: 0 })
  const replaced = r.bool('replaced') ?? false
  const note = r.text('note', { max: 200 }) ?? ''
  return {
    vehicleId: vehicleId as string,
    readOn: readOn as string,
    value: value as number,
    replaced,
    note,
  }
}

const columnsOf = (input: OdometerLogInput) => ({
    vehicle_id: input.vehicleId,
    read_on: input.readOn,
    value: input.value,
    replaced: input.replaced ? 1 : 0,
    note: input.note ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/odometer-log-refs.ts). */
export interface OdometerLogRefs {
  vehicleId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: OdometerLogRefs, input: OdometerLogInput, before?: OdometerLogRow) {
  const links = [
    { path: 'vehicleId', value: input.vehicleId, old: before?.vehicle_id, find: refs.vehicleId },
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

const READ_ALL = 'fleet.odometer-log.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": fleet.odometer-log.read-all izni olmayan kullanıcı yalnızca kendisinin kayıtları
 * görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function odometerLogScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<OdometerLogRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ driver_user_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleOdometerLog(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<OdometerLogRow, 'driver_user_id'>) => boolean> {
  const scope = await odometerLogScope(ctx)
  return (row) => matchesAny<OdometerLogRow>(scope, row)
}

export function odometerLogQueryHandlers(table: ScopedTable<OdometerLogRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, OdometerLogDto[]> = {
    query: ListOdometerLogs,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['read_on', 'desc'], ['created_at', 'desc']] })).filter(await visibleOdometerLog(ctx)).map(toOdometerLog)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<OdometerLogDto>> = {
    query: PageOdometerLogs,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await odometerLogScope(ctx)], views: { mine: [{ driver_user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['read_on', 'desc'], ['created_at', 'desc']] },
        grid,
        { vehicleId: 'vehicle_id', driverUserId: 'driver_user_id' }
      )
      return { ...found, rows: found.rows.map(toOdometerLog) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, OdometerLogDto> = {
    query: GetOdometerLog,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleOdometerLog(ctx))(row)) throw new NotFoundError(__('Km okuması bulunamadı.'))
      return toOdometerLog(row)
    },
  }
  return [list, page, get]
}

export function odometerLogCommandHandlers(table: ScopedTable<OdometerLogRow>, refs: OdometerLogRefs, rules: RecordRules<OdometerLogInput, OdometerLogRow>) {
  const create: CommandHandlerRegistration<OdometerLogInput, OdometerLogDto> = {
    command: CreateOdometerLog,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readOdometerLogInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: OdometerLogRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        driver_user_id: null,
        total_km: null,
        source: 'manual',
        source_id: '',
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toOdometerLog(row)
    },
  }

  const update: CommandHandlerRegistration<OdometerLogInput & { id: string; version: number }, OdometerLogDto> = {
    command: UpdateOdometerLog,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readOdometerLogInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleOdometerLog(ctx))(before)) throw new NotFoundError(__('Km okuması bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: OdometerLogRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, before.id)
      return toOdometerLog(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteOdometerLog,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleOdometerLog(ctx))(row)) throw new NotFoundError(__('Km okuması bulunamadı.'))
      await rules.remove?.(row, ctx)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await rules.removed?.(row, ctx)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
