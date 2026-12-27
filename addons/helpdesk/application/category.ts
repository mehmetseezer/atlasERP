/**
 * Kategoriler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateCategory,
  DeleteCategory,
  GetCategory,
  ListCategories,
  UpdateCategory,
  type CategoryDefaultPriority,
  type CategoryDto,
  type CategoryInput,
} from '../contracts/index.ts'

export type CategoryRow = {
  id: string
  company_id: string
  name: string
  parent_id: string | null
  default_team_id: string | null
  default_priority: string | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'helpdesk.category.read' } as const
const CREATE = { permission: 'helpdesk.category.create' } as const
const UPDATE = { permission: 'helpdesk.category.update' } as const
const DELETE = { permission: 'helpdesk.category.delete' } as const
const RESOURCE = 'helpdesk.category'


export function toCategory(r: CategoryRow): CategoryDto {
  return {
    id: r.id,
    name: r.name,
    parentId: r.parent_id,
    defaultTeamId: r.default_team_id,
    defaultPriority: r.default_priority as CategoryDefaultPriority | null,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCategoryInput(r: InputReader): CategoryInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const parentId = r.text('parentId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const defaultTeamId = r.text('defaultTeamId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const defaultPriority = r.text('defaultPriority', { pattern: /^(low|normal|high|urgent)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const active = r.bool('active') ?? true
  return {
    name,
    ...(parentId !== undefined ? { parentId } : {}),
    ...(defaultTeamId !== undefined ? { defaultTeamId } : {}),
    ...(defaultPriority !== undefined ? { defaultPriority: defaultPriority as CategoryDefaultPriority } : {}),
    active,
  }
}

const columnsOf = (input: CategoryInput) => ({
    name: input.name,
    parent_id: input.parentId ?? null,
    default_team_id: input.defaultTeamId ?? null,
    default_priority: input.defaultPriority ?? null,
    active: input.active ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/category-refs.ts). */
export interface CategoryRefs {
  parentId(id: string): Promise<unknown>
  defaultTeamId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: CategoryRefs, input: CategoryInput, before?: CategoryRow) {
  const links = [
    { path: 'parentId', value: input.parentId, old: before?.parent_id, find: refs.parentId },
    { path: 'defaultTeamId', value: input.defaultTeamId, old: before?.default_team_id, find: refs.defaultTeamId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

export function categoryQueryHandlers(table: ScopedTable<CategoryRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CategoryDto[]> = {
    query: ListCategories,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toCategory)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CategoryDto> = {
    query: GetCategory,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kategori bulunamadı.'))
      return toCategory(row)
    },
  }
  return [list, get]
}

export function categoryCommandHandlers(table: ScopedTable<CategoryRow>, refs: CategoryRefs) {
  const create: CommandHandlerRegistration<CategoryInput, CategoryDto> = {
    command: CreateCategory,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readCategoryInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: CategoryRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toCategory(row)
    },
  }

  const update: CommandHandlerRegistration<CategoryInput & { id: string; version: number }, CategoryDto> = {
    command: UpdateCategory,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCategoryInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kategori bulunamadı.'))
      if (input.parentId === before.id)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'parentId', message: __('kayıt kendisine bağlanamaz') }])
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toCategory({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCategory,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kategori bulunamadı.'))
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
