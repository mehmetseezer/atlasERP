/**
 * Kıymet sayımları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateCount,
  DeleteCount,
  GetCount,
  ListCounts,
  PageCounts,
  UpdateCount,
  StartCount,
  CompleteCount,
  CancelCount,
  CountMachine,
  type CountStatus,
  type CountDto,
  type CountInput,
} from '../contracts/index.ts'
import { closeCountLines, openCountLines, type CountTables } from './count-lines.ts'

export type CountRow = {
  id: string
  company_id: string
  number: string
  counted_on: string
  location_id: string | null
  counter_user_id: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'assets.count.read' } as const
const CREATE = { permission: 'assets.count.create' } as const
const UPDATE = { permission: 'assets.count.update' } as const
const DELETE = { permission: 'assets.count.delete' } as const
const RESOURCE = 'assets.count'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const CountSequence = {
  code: RESOURCE,
  pattern: 'KS-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Kıymet sayımı',
} as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toCount(r: CountRow): CountDto {
  return {
    id: r.id,
    number: r.number,
    countedOn: r.counted_on,
    locationId: r.location_id,
    counterUserId: r.counter_user_id,
    notes: r.notes,
    status: r.status as CountStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCountInput(r: InputReader): CountInput {
  const countedOn = r.text('countedOn', { required: true, max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const locationId = r.text('locationId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const counterUserId = r.text('counterUserId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    countedOn: countedOn as string,
    ...(locationId !== undefined ? { locationId } : {}),
    ...(counterUserId !== undefined ? { counterUserId } : {}),
    notes,
  }
}

const columnsOf = (input: CountInput) => ({
    counted_on: input.countedOn,
    location_id: input.locationId ?? null,
    counter_user_id: input.counterUserId ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/count-refs.ts). */
export interface CountRefs {
  locationId(id: string): Promise<unknown>
  counterUserId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: CountRefs, input: CountInput, before?: CountRow, me?: string | null) {
  const links = [
    { path: 'locationId', value: input.locationId, old: before?.location_id, find: refs.locationId },
    { path: 'counterUserId', value: input.counterUserId, old: before?.counter_user_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.counterUserId(id)) },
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
export const countChanges = (before: CountRow, after: CountRow) =>
  auditDiff({ ...toCount(before) }, { ...toCount(after) }, ['countedOn', 'locationId', 'counterUserId', 'notes', 'status'])

const statusLabel = (id: string) => CountMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: CountRow) {
  if (row.status !== CountMachine.initial)
    throw new ValidationError(
      `Yalnızca "${statusLabel(CountMachine.initial)}" durumundaki kayıt değiştirilebilir (şu an: ${statusLabel(row.status)}).`,
      []
    )
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: CountTables,
  command: CommandHandlerRegistration<{ id: string; version: number }, CountDto>['command'],
  id: (typeof CountMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, CountDto> {
  const table = t.counts
  const step = CountMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `assets.count.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Kıymet sayımı bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      if (id === 'start') await openCountLines(t, ctx, before)
      if (id === 'complete') await closeCountLines(t, before)
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: CountRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, countChanges(before, after))
      return toCount(after)
    },
  }
}

export function countQueryHandlers(table: ScopedTable<CountRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CountDto[]> = {
    query: ListCounts,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toCount)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<CountDto>> = {
    query: PageCounts,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(CountMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', locationId: 'location_id', counterUserId: 'counter_user_id' }
      )
      return { ...found, rows: found.rows.map(toCount) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CountDto> = {
    query: GetCount,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Kıymet sayımı bulunamadı.')
      return toCount(row)
    },
  }
  return [list, page, get]
}

export function countCommandHandlers(t: CountTables, refs: CountRefs) {
  const table = t.counts
  const create: CommandHandlerRegistration<CountInput, CountDto> = {
    command: CreateCount,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readCountInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: CountRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(CountSequence.code),
        ...columnsOf(input),
        status: CountMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toCount(row)
    },
  }

  const update: CommandHandlerRegistration<CountInput & { id: string; version: number }, CountDto> = {
    command: UpdateCount,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCountInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Kıymet sayımı bulunamadı.')
      assertEditable(before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: CountRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, countChanges(before, after))
      return toCount(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCount,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Kıymet sayımı bulunamadı.')
      assertEditable(row)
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

  return [create, update, remove, transition(t, StartCount, 'start'), transition(t, CompleteCount, 'complete'), transition(t, CancelCount, 'cancel')]
}
