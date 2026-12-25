/**
 * Sayaç okumaları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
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
  CreateMeterReading,
  DeleteMeterReading,
  GetMeterReading,
  ListMeterReadings,
  PageMeterReadings,
  UpdateMeterReading,
  type MeterReadingDto,
  type MeterReadingInput,
} from '../contracts/index.ts'
import { totalAfter } from '../domain/meter.ts'
import { runMeterPlans } from './planning.ts'
import type { MaintenanceDeps } from './rows.ts'

export type MeterReadingRow = {
  id: string
  company_id: string
  meter_id: string
  read_on: string
  value: string
  replaced: number
  total_after: string | null
  note: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'maintenance.meter-reading.read' } as const
const CREATE = { permission: 'maintenance.meter-reading.create' } as const
const UPDATE = { permission: 'maintenance.meter-reading.update' } as const
const DELETE = { permission: 'maintenance.meter-reading.delete' } as const
const RESOURCE = 'maintenance.meter-reading'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toMeterReading(r: MeterReadingRow): MeterReadingDto {
  return {
    id: r.id,
    meterId: r.meter_id,
    readOn: r.read_on,
    value: r.value,
    replaced: r.replaced === 1,
    totalAfter: r.total_after,
    note: r.note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readMeterReadingInput(r: InputReader): MeterReadingInput {
  const meterId = r.text('meterId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const readOn = r.text('readOn', { required: true, max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const value = r.text('value', { required: true, max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  r.range('value', value, { min: '0' })
  const replaced = r.bool('replaced') ?? false
  const note = r.text('note', { max: 200 }) ?? ''
  return {
    meterId: meterId as string,
    readOn: readOn as string,
    value: value as string,
    replaced,
    note,
  }
}

const columnsOf = (input: MeterReadingInput) => ({
    meter_id: input.meterId,
    read_on: input.readOn,
    value: input.value,
    replaced: input.replaced ? 1 : 0,
    note: input.note ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/meter-reading-refs.ts). */
export interface MeterReadingRefs {
  meterId(id: string): Promise<unknown>
}

/** Bağlantı alanı var olan bir kaydı göstermeli. */
async function assertRefs(refs: MeterReadingRefs, input: MeterReadingInput) {
  const links = [
    { path: 'meterId', value: input.meterId, find: refs.meterId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, find } of links) {
    if (!value) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: 'kayıt bulunamadı' })
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}

export function meterReadingQueryHandlers(table: ScopedTable<MeterReadingRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, MeterReadingDto[]> = {
    query: ListMeterReadings,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['read_on', 'desc'], ['created_at', 'desc']] })).map(toMeterReading)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<MeterReadingDto>> = {
    query: PageMeterReadings,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['read_on', 'desc'], ['created_at', 'desc']] },
        grid,
        { meterId: 'meter_id', note: 'note' }
      )
      return { ...found, rows: found.rows.map(toMeterReading) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, MeterReadingDto> = {
    query: GetMeterReading,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Sayaç okuması bulunamadı.')
      return toMeterReading(row)
    },
  }
  return [list, page, get]
}

/**
 * Okumalar sırayla girilir: yeni okuma sonuncudan eski olamaz; yalnızca son okuma düzeltilir ya da silinir. Böylece
 * toplam çalışma ve planların eşiği geriye dönük değişmez.
 */
const newestFirst: Array<['read_on' | 'created_at', 'desc']> = [['read_on', 'desc'], ['created_at', 'desc']]
async function lockLatest(deps: MaintenanceDeps, id: string): Promise<{ row: MeterReadingRow; previous: MeterReadingRow | undefined }> {
  const row = await deps.t.meterReadings.lockForUpdate({ id })
  if (!row) throw new NotFoundError('Sayaç okuması bulunamadı.')
  await deps.t.meters.lockForUpdate({ id: row.meter_id })
  const [latest, previous] = await deps.t.meterReadings.find({ meter_id: row.meter_id }, { orderBy: newestFirst, limit: 2 })
  if (latest?.id !== row.id) throw new ConflictError('Yalnızca sayacın son okuması değiştirilebilir ya da silinebilir.')
  return { row, previous }
}

/** Okumanın toplam çalışmasını hesaplar; tarih ya da gösterge geriye gidiyorsa hata verir. */
function totalOf(input: MeterReadingInput, previous: MeterReadingRow | undefined, today: string): string {
  if (input.readOn > today) throw new ValidationError('Geçersiz girdi', [{ path: 'readOn', message: 'ileri tarihli okuma girilemez' }])
  if (previous && input.readOn < previous.read_on)
    throw new ValidationError('Geçersiz girdi', [{ path: 'readOn', message: `son okumadan (${previous.read_on.split('-').reverse().join('.')}) eski olamaz` }])
  const total = totalAfter(previous && { value: previous.value, total: previous.total_after ?? previous.value }, input.value, input.replaced === true)
  if (total === undefined)
    throw new ValidationError('Geçersiz girdi', [{ path: 'value', message: `son göstergeden (${previous!.value}) küçük; sayaç değiştiyse ya da sıfırlandıysa işaretleyin` }])
  return total
}

const writeMeter = (deps: MaintenanceDeps, ctx: HandlerContext, meterId: string, last: MeterReadingRow | undefined) =>
  deps.t.meters.update({ id: meterId }, { current_value: last?.value ?? null, total_value: last?.total_after ?? null, last_read_on: last?.read_on ?? null, updated_at: ctx.now().toISOString() })

export function meterReadingCommandHandlers(deps: MaintenanceDeps, refs: MeterReadingRefs) {
  const table = deps.t.meterReadings
  const create: CommandHandlerRegistration<MeterReadingInput, MeterReadingDto> = {
    command: CreateMeterReading,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readMeterReadingInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const meter = await deps.t.meters.lockForUpdate({ id: input.meterId })
      if (meter?.active !== 1) throw new ValidationError('Geçersiz girdi', [{ path: 'meterId', message: 'sayaç kullanımda değil' }])
      const [previous] = await table.find({ meter_id: input.meterId }, { orderBy: newestFirst, limit: 1 })
      const total = totalOf(input, previous, localDate(ctx.now()))
      const now = ctx.now().toISOString()
      const row: MeterReadingRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        total_after: total,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await writeMeter(deps, ctx, row.meter_id, row)
      await runMeterPlans(deps, ctx, row.meter_id)
      ctx.audit.resource(RESOURCE, row.id)
      return toMeterReading(row)
    },
  }

  const update: CommandHandlerRegistration<MeterReadingInput & { id: string; version: number }, MeterReadingDto> = {
    command: UpdateMeterReading,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readMeterReadingInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const { row: before, previous } = await lockLatest(deps, input.id)
      if (input.meterId !== before.meter_id) throw new ValidationError('Geçersiz girdi', [{ path: 'meterId', message: 'okumanın sayacı değiştirilemez' }])
      const patch = { ...columnsOf(input), total_after: totalOf(input, previous, localDate(ctx.now())), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: MeterReadingRow = { ...before, ...patch, version }
      await writeMeter(deps, ctx, after.meter_id, after)
      await runMeterPlans(deps, ctx, after.meter_id)
      ctx.audit.resource(RESOURCE, before.id)
      return toMeterReading(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteMeterReading,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const { row, previous } = await lockLatest(deps, input.id)
      await table.delete({ id: row.id })
      await writeMeter(deps, ctx, row.meter_id, previous)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
