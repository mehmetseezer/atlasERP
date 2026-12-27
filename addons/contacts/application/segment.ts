/**
 * Segmentler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateSegment,
  DeleteSegment,
  GetSegment,
  ListSegments,
  PageSegments,
  UpdateSegment,
  type SegmentDto,
  type SegmentInput,
} from '../contracts/index.ts'

export type SegmentRow = {
  id: string
  company_id: string
  name: string
  description: string
  version: number
  created_at: string
  updated_at: string
}

// Segment, cari grubu gibi kurulum kaydıdır: cariyi gören görür, ayarları yöneten değiştirir.
const READ = { permission: 'contacts.partner.read' } as const
const CREATE = { permission: 'contacts.settings.manage' } as const
const UPDATE = CREATE
const DELETE = CREATE
const RESOURCE = 'contacts.segment'


export function toSegment(r: SegmentRow): SegmentDto {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readSegmentInput(r: InputReader): SegmentInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const description = r.text('description', { max: 200 }) ?? ''
  return {
    name,
    description,
  }
}

const columnsOf = (input: SegmentInput) => ({
    name: input.name,
    description: input.description ?? '',
})

/** Birlikte benzersiz alanlar; biri boşsa kayıt kurala girmez. Eşzamanlı kaydı tablodaki benzersiz indeks durdurur. */
async function assertUniqueSets(table: ScopedTable<SegmentRow>, input: SegmentInput, selfId?: string) {
  const sets: ReadonlyArray<{ where: Partial<SegmentRow>; paths: readonly string[]; message: string }> = [
    { where: { name: input.name }, paths: ['name'], message: __('bu değerle kayıt var') },
  ]
  for (const { where, paths, message } of sets) {
    if (Object.values(where).some((v) => v === null || v === '')) continue
    const clash = await table.findOne(where)
    if (clash && clash.id !== selfId) throw new ValidationError(__('Geçersiz girdi'), paths.map((path) => ({ path, message })))
  }
}

export function segmentQueryHandlers(table: ScopedTable<SegmentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, SegmentDto[]> = {
    query: ListSegments,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toSegment)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<SegmentDto>> = {
    query: PageSegments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', description: 'description' }
      )
      return { ...found, rows: found.rows.map(toSegment) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, SegmentDto> = {
    query: GetSegment,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Segment bulunamadı.'))
      return toSegment(row)
    },
  }
  return [list, page, get]
}

export function segmentCommandHandlers(table: ScopedTable<SegmentRow>) {
  const create: CommandHandlerRegistration<SegmentInput, SegmentDto> = {
    command: CreateSegment,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readSegmentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUniqueSets(table, input)
      const now = ctx.now().toISOString()
      const row: SegmentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toSegment(row)
    },
  }

  const update: CommandHandlerRegistration<SegmentInput & { id: string; version: number }, SegmentDto> = {
    command: UpdateSegment,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readSegmentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Segment bulunamadı.'))
      await assertUniqueSets(table, input, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toSegment({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSegment,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Segment bulunamadı.'))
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
