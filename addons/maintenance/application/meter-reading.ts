/**
 * Sayaç okumaları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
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
  CreateMeterReading,
  DeleteMeterReading,
  GetMeterReading,
  ListMeterReadings,
  PageMeterReadings,
  UpdateMeterReading,
  type MeterReadingDto,
  type MeterReadingInput,
} from '../contracts/index.ts'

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

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: MeterReadingRefs, input: MeterReadingInput, before?: MeterReadingRow) {
  const links = [
    { path: 'meterId', value: input.meterId, old: before?.meter_id, find: refs.meterId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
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
      return (await table.find({}, { orderBy: [['note', 'asc']] })).map(toMeterReading)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<MeterReadingDto>> = {
    query: PageMeterReadings,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['note', 'asc']] },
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

export function meterReadingCommandHandlers(table: ScopedTable<MeterReadingRow>, refs: MeterReadingRefs) {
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
      const now = ctx.now().toISOString()
      const row: MeterReadingRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        total_after: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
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
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Sayaç okuması bulunamadı.')
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toMeterReading({ ...before, ...patch, version })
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
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Sayaç okuması bulunamadı.')
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
