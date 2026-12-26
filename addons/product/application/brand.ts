/**
 * Markalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateBrand,
  DeleteBrand,
  GetBrand,
  ListBrands,
  PageBrands,
  UpdateBrand,
  type BrandDto,
  type BrandInput,
} from '../contracts/index.ts'
import { READ, SETTINGS } from './deps.ts'

export type BrandRow = {
  id: string
  company_id: string
  name: string
  website: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

// Marka, kategori ve özellik gibi kurulum kaydıdır: ürünü gören görür, ayarları yöneten değiştirir.
const CREATE = SETTINGS
const UPDATE = SETTINGS
const DELETE = SETTINGS
const RESOURCE = 'product.brand'


export function toBrand(r: BrandRow): BrandDto {
  return {
    id: r.id,
    name: r.name,
    website: r.website,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readBrandInput(r: InputReader): BrandInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const website = r.text('website', { max: 200 }) ?? ''
  const isActive = r.bool('isActive') ?? true
  return {
    name,
    website,
    isActive,
  }
}

const columnsOf = (input: BrandInput) => ({
    name: input.name,
    website: input.website ?? '',
    is_active: input.isActive ? 1 : 0,
})

/** Birlikte benzersiz alanlar; biri boşsa kayıt kurala girmez. Eşzamanlı kaydı tablodaki benzersiz indeks durdurur. */
async function assertUniqueSets(table: ScopedTable<BrandRow>, input: BrandInput, selfId?: string) {
  const sets: ReadonlyArray<{ where: Partial<BrandRow>; paths: readonly string[]; message: string }> = [
    { where: { name: input.name }, paths: ['name'], message: 'bu değerle kayıt var' },
  ]
  for (const { where, paths, message } of sets) {
    if (Object.values(where).some((v) => v === null || v === '')) continue
    const clash = await table.findOne(where)
    if (clash && clash.id !== selfId) throw new ValidationError('Geçersiz girdi', paths.map((path) => ({ path, message })))
  }
}

export function brandQueryHandlers(table: ScopedTable<BrandRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, BrandDto[]> = {
    query: ListBrands,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toBrand)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<BrandDto>> = {
    query: PageBrands,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', website: 'website' }
      )
      return { ...found, rows: found.rows.map(toBrand) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, BrandDto> = {
    query: GetBrand,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Marka bulunamadı.')
      return toBrand(row)
    },
  }
  return [list, page, get]
}

export function brandCommandHandlers(table: ScopedTable<BrandRow>) {
  const create: CommandHandlerRegistration<BrandInput, BrandDto> = {
    command: CreateBrand,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readBrandInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUniqueSets(table, input)
      const now = ctx.now().toISOString()
      const row: BrandRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toBrand(row)
    },
  }

  const update: CommandHandlerRegistration<BrandInput & { id: string; version: number }, BrandDto> = {
    command: UpdateBrand,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readBrandInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Marka bulunamadı.')
      await assertUniqueSets(table, input, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toBrand({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteBrand,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Marka bulunamadı.')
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
