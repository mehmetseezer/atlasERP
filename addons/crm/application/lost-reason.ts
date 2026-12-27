/**
 * Kayıp nedenleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateLostReason,
  DeleteLostReason,
  GetLostReason,
  ListLostReasons,
  UpdateLostReason,
  DefaultLostReasons,
  LoadDefaultLostReasons,
  type LostReasonDto,
  type LostReasonInput,
} from '../contracts/index.ts'

export type LostReasonRow = {
  id: string
  company_id: string
  code: string
  name: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.lost-reason.read' } as const
const CREATE = { permission: 'crm.lost-reason.create' } as const
const UPDATE = { permission: 'crm.lost-reason.update' } as const
const DELETE = { permission: 'crm.lost-reason.delete' } as const
const RESOURCE = 'crm.lost-reason'
const CODE = /^[A-Z0-9_-]+$/

export function toLostReason(r: LostReasonRow): LostReasonDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readLostReasonInput(r: InputReader): LostReasonInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const isActive = r.bool('isActive') ?? true
  return {
    code,
    name,
    isActive,
  }
}

const columnsOf = (input: LostReasonInput) => ({
    code: input.code,
    name: input.name,
    is_active: input.isActive ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<LostReasonRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function lostReasonQueryHandlers(table: ScopedTable<LostReasonRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, LostReasonDto[]> = {
    query: ListLostReasons,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toLostReason)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, LostReasonDto> = {
    query: GetLostReason,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kayıp nedeni bulunamadı.'))
      return toLostReason(row)
    },
  }
  return [list, get]
}

export function lostReasonCommandHandlers(table: ScopedTable<LostReasonRow>) {
  const create: CommandHandlerRegistration<LostReasonInput, LostReasonDto> = {
    command: CreateLostReason,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readLostReasonInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: LostReasonRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toLostReason(row)
    },
  }

  const update: CommandHandlerRegistration<LostReasonInput & { id: string; version: number }, LostReasonDto> = {
    command: UpdateLostReason,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readLostReasonInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kayıp nedeni bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toLostReason({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteLostReason,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kayıp nedeni bulunamadı.'))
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
    command: LoadDefaultLostReasons,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultLostReasons) {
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
