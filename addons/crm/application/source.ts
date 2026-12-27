/**
 * Kaynaklar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateSource,
  DeleteSource,
  GetSource,
  ListSources,
  UpdateSource,
  type SourceKind,
  DefaultSources,
  LoadDefaultSources,
  type SourceDto,
  type SourceInput,
} from '../contracts/index.ts'

export type SourceRow = {
  id: string
  company_id: string
  code: string
  name: string
  kind: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.source.read' } as const
const CREATE = { permission: 'crm.source.create' } as const
const UPDATE = { permission: 'crm.source.update' } as const
const DELETE = { permission: 'crm.source.delete' } as const
const RESOURCE = 'crm.source'
const CODE = /^[A-Z0-9_-]+$/

export function toSource(r: SourceRow): SourceDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind as SourceKind,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readSourceInput(r: InputReader): SourceInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const kind = r.text('kind', { required: true, pattern: /^(web|fair|phone|campaign|referral)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  return {
    code,
    name,
    kind: kind as SourceKind,
  }
}

const columnsOf = (input: SourceInput) => ({
    code: input.code,
    name: input.name,
    kind: input.kind,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<SourceRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function sourceQueryHandlers(table: ScopedTable<SourceRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, SourceDto[]> = {
    query: ListSources,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toSource)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, SourceDto> = {
    query: GetSource,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kaynak bulunamadı.'))
      return toSource(row)
    },
  }
  return [list, get]
}

export function sourceCommandHandlers(table: ScopedTable<SourceRow>) {
  const create: CommandHandlerRegistration<SourceInput, SourceDto> = {
    command: CreateSource,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readSourceInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: SourceRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toSource(row)
    },
  }

  const update: CommandHandlerRegistration<SourceInput & { id: string; version: number }, SourceDto> = {
    command: UpdateSource,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readSourceInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kaynak bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toSource({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSource,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kaynak bulunamadı.'))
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
    command: LoadDefaultSources,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultSources) {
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
