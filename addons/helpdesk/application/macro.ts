/**
 * Yanıt şablonları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateMacro,
  DeleteMacro,
  GetMacro,
  ListMacros,
  UpdateMacro,
  type MacroNextStatus,
  type MacroDto,
  type MacroInput,
} from '../contracts/index.ts'

export type MacroRow = {
  id: string
  company_id: string
  name: string
  body: string
  next_status: string | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'helpdesk.macro.read' } as const
const CREATE = { permission: 'helpdesk.macro.create' } as const
const UPDATE = { permission: 'helpdesk.macro.update' } as const
const DELETE = { permission: 'helpdesk.macro.delete' } as const
const RESOURCE = 'helpdesk.macro'


export function toMacro(r: MacroRow): MacroDto {
  return {
    id: r.id,
    name: r.name,
    body: r.body,
    nextStatus: r.next_status as MacroNextStatus | null,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readMacroInput(r: InputReader): MacroInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const body = r.text('body', { required: true, max: 2000 }) ?? ''
  const nextStatus = r.text('nextStatus', { pattern: /^(pending_customer|resolved)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const active = r.bool('active') ?? true
  return {
    name,
    body,
    ...(nextStatus !== undefined ? { nextStatus: nextStatus as MacroNextStatus } : {}),
    active,
  }
}

const columnsOf = (input: MacroInput) => ({
    name: input.name,
    body: input.body,
    next_status: input.nextStatus ?? null,
    active: input.active ? 1 : 0,
})

export function macroQueryHandlers(table: ScopedTable<MacroRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, MacroDto[]> = {
    query: ListMacros,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toMacro)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, MacroDto> = {
    query: GetMacro,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Yanıt şablonu bulunamadı.'))
      return toMacro(row)
    },
  }
  return [list, get]
}

export function macroCommandHandlers(table: ScopedTable<MacroRow>) {
  const create: CommandHandlerRegistration<MacroInput, MacroDto> = {
    command: CreateMacro,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readMacroInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const row: MacroRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toMacro(row)
    },
  }

  const update: CommandHandlerRegistration<MacroInput & { id: string; version: number }, MacroDto> = {
    command: UpdateMacro,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readMacroInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Yanıt şablonu bulunamadı.'))
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toMacro({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteMacro,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Yanıt şablonu bulunamadı.'))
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
