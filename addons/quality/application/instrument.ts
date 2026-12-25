/**
 * Ölçüm aletleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  auditDiff,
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
  CreateInstrument,
  DeleteInstrument,
  GetInstrument,
  ListInstruments,
  PageInstruments,
  UpdateInstrument,
  type InstrumentDto,
  type InstrumentInput,
} from '../contracts/index.ts'

export type InstrumentRow = {
  id: string
  company_id: string
  code: string
  name: string
  serial_no: string
  location: string
  interval_days: number
  calibrated_on: string | null
  certificate_no: string
  next_due_on: string | null
  responsible_id: string | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'quality.instrument.read' } as const
const CREATE = { permission: 'quality.instrument.create' } as const
const UPDATE = { permission: 'quality.instrument.update' } as const
const DELETE = { permission: 'quality.instrument.delete' } as const
const RESOURCE = 'quality.instrument'
const CODE = /^[A-Z0-9_-]+$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toInstrument(r: InstrumentRow): InstrumentDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    serialNo: r.serial_no,
    location: r.location,
    intervalDays: r.interval_days,
    calibratedOn: r.calibrated_on,
    certificateNo: r.certificate_no,
    nextDueOn: r.next_due_on,
    responsibleId: r.responsible_id,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readInstrumentInput(r: InputReader): InstrumentInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: 'büyük harf, rakam, - ve _' })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const serialNo = r.text('serialNo', { max: 200 }) ?? ''
  const location = r.text('location', { max: 200 }) ?? ''
  const intervalDays = r.int('intervalDays', { required: true, min: 1, max: 3650 })
  const calibratedOn = r.text('calibratedOn', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const certificateNo = r.text('certificateNo', { max: 200 }) ?? ''
  const responsibleId = r.text('responsibleId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    serialNo,
    location,
    intervalDays: intervalDays as number,
    ...(calibratedOn !== undefined ? { calibratedOn } : {}),
    certificateNo,
    ...(responsibleId !== undefined ? { responsibleId } : {}),
    active,
  }
}

const columnsOf = (input: InstrumentInput) => ({
    code: input.code,
    name: input.name,
    serial_no: input.serialNo ?? '',
    location: input.location ?? '',
    interval_days: input.intervalDays,
    calibrated_on: input.calibratedOn ?? null,
    certificate_no: input.certificateNo ?? '',
    responsible_id: input.responsibleId ?? null,
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<InstrumentRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError('Geçersiz girdi', [{ path: 'code', message: 'bu kod kullanılıyor' }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/instrument-refs.ts). */
export interface InstrumentRefs {
  responsibleId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: InstrumentRefs, input: InstrumentInput, before?: InstrumentRow) {
  const links = [
    { path: 'responsibleId', value: input.responsibleId, old: before?.responsible_id, find: refs.responsibleId },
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

/** Geçmişte görünen alan farkı */
export const instrumentChanges = (before: InstrumentRow, after: InstrumentRow) =>
  auditDiff({ ...toInstrument(before) }, { ...toInstrument(after) }, ['code', 'name', 'serialNo', 'location', 'intervalDays', 'calibratedOn', 'certificateNo', 'nextDueOn', 'responsibleId', 'active'])

export function instrumentQueryHandlers(table: ScopedTable<InstrumentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, InstrumentDto[]> = {
    query: ListInstruments,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toInstrument)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<InstrumentDto>> = {
    query: PageInstruments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', serialNo: 'serial_no', location: 'location' }
      )
      return { ...found, rows: found.rows.map(toInstrument) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, InstrumentDto> = {
    query: GetInstrument,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Ölçüm aleti bulunamadı.')
      return toInstrument(row)
    },
  }
  return [list, page, get]
}

export function instrumentCommandHandlers(table: ScopedTable<InstrumentRow>, refs: InstrumentRefs) {
  const create: CommandHandlerRegistration<InstrumentInput, InstrumentDto> = {
    command: CreateInstrument,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readInstrumentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: InstrumentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        next_due_on: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toInstrument(row)
    },
  }

  const update: CommandHandlerRegistration<InstrumentInput & { id: string; version: number }, InstrumentDto> = {
    command: UpdateInstrument,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readInstrumentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Ölçüm aleti bulunamadı.')
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: InstrumentRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, instrumentChanges(before, after))
      return toInstrument(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteInstrument,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Ölçüm aleti bulunamadı.')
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
