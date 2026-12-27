/**
 * Arıza kodları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateFailureCode,
  DeleteFailureCode,
  GetFailureCode,
  ListFailureCodes,
  UpdateFailureCode,
  type FailureCodeCategory,
  DefaultFailureCodes,
  LoadDefaultFailureCodes,
  type FailureCodeDto,
  type FailureCodeInput,
} from '../contracts/index.ts'

export type FailureCodeRow = {
  id: string
  company_id: string
  code: string
  name: string
  category: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'maintenance.failure-code.read' } as const
const CREATE = { permission: 'maintenance.failure-code.create' } as const
const UPDATE = { permission: 'maintenance.failure-code.update' } as const
const DELETE = { permission: 'maintenance.failure-code.delete' } as const
const RESOURCE = 'maintenance.failure-code'
const CODE = /^[A-Z0-9_-]+$/

export function toFailureCode(r: FailureCodeRow): FailureCodeDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    category: r.category as FailureCodeCategory,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readFailureCodeInput(r: InputReader): FailureCodeInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const category = r.text('category', { required: true, pattern: /^(mechanical|electrical|hydraulic|software|operator|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    category: category as FailureCodeCategory,
    active,
  }
}

const columnsOf = (input: FailureCodeInput) => ({
    code: input.code,
    name: input.name,
    category: input.category,
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<FailureCodeRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function failureCodeQueryHandlers(table: ScopedTable<FailureCodeRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, FailureCodeDto[]> = {
    query: ListFailureCodes,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toFailureCode)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, FailureCodeDto> = {
    query: GetFailureCode,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Arıza kodu bulunamadı.'))
      return toFailureCode(row)
    },
  }
  return [list, get]
}

export function failureCodeCommandHandlers(table: ScopedTable<FailureCodeRow>) {
  const create: CommandHandlerRegistration<FailureCodeInput, FailureCodeDto> = {
    command: CreateFailureCode,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readFailureCodeInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: FailureCodeRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toFailureCode(row)
    },
  }

  const update: CommandHandlerRegistration<FailureCodeInput & { id: string; version: number }, FailureCodeDto> = {
    command: UpdateFailureCode,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readFailureCodeInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Arıza kodu bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toFailureCode({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteFailureCode,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Arıza kodu bulunamadı.'))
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
    command: LoadDefaultFailureCodes,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultFailureCodes) {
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
