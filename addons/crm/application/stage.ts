/**
 * Aşamalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateStage,
  DeleteStage,
  GetStage,
  ListStages,
  UpdateStage,
  DefaultStages,
  LoadDefaultStages,
  type StageDto,
  type StageInput,
} from '../contracts/index.ts'

export type StageRow = {
  id: string
  company_id: string
  code: string
  name: string
  sequence: number
  probability: number
  requires_revenue: number
  requires_close: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.stage.read' } as const
const CREATE = { permission: 'crm.stage.create' } as const
const UPDATE = { permission: 'crm.stage.update' } as const
const DELETE = { permission: 'crm.stage.delete' } as const
const RESOURCE = 'crm.stage'
const CODE = /^[A-Z0-9_-]+$/

export function toStage(r: StageRow): StageDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    sequence: r.sequence,
    probability: r.probability,
    requiresRevenue: r.requires_revenue === 1,
    requiresClose: r.requires_close === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readStageInput(r: InputReader): StageInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const sequence = r.int('sequence', { required: true, min: 0 })
  const probability = r.int('probability', { required: true, min: 0 })
  const requiresRevenue = r.bool('requiresRevenue') ?? false
  const requiresClose = r.bool('requiresClose') ?? false
  return {
    code,
    name,
    sequence: sequence as number,
    probability: probability as number,
    requiresRevenue,
    requiresClose,
  }
}

const columnsOf = (input: StageInput) => ({
    code: input.code,
    name: input.name,
    sequence: input.sequence,
    probability: input.probability,
    requires_revenue: input.requiresRevenue ? 1 : 0,
    requires_close: input.requiresClose ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<StageRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function stageQueryHandlers(table: ScopedTable<StageRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, StageDto[]> = {
    query: ListStages,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toStage)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, StageDto> = {
    query: GetStage,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Aşama bulunamadı.'))
      return toStage(row)
    },
  }
  return [list, get]
}

export function stageCommandHandlers(table: ScopedTable<StageRow>) {
  const create: CommandHandlerRegistration<StageInput, StageDto> = {
    command: CreateStage,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readStageInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: StageRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toStage(row)
    },
  }

  const update: CommandHandlerRegistration<StageInput & { id: string; version: number }, StageDto> = {
    command: UpdateStage,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readStageInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Aşama bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toStage({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteStage,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Aşama bulunamadı.'))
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
    command: LoadDefaultStages,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultStages) {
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
