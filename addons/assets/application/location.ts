/**
 * Yerler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateLocation,
  DeleteLocation,
  GetLocation,
  ListLocations,
  UpdateLocation,
  type LocationDto,
  type LocationInput,
} from '../contracts/index.ts'

export type LocationRow = {
  id: string
  company_id: string
  code: string
  name: string
  address: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'assets.location.read' } as const
const CREATE = { permission: 'assets.location.create' } as const
const UPDATE = { permission: 'assets.location.update' } as const
const DELETE = { permission: 'assets.location.delete' } as const
const RESOURCE = 'assets.location'
const CODE = /^[A-Z0-9_-]+$/

export function toLocation(r: LocationRow): LocationDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    address: r.address,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readLocationInput(r: InputReader): LocationInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const address = r.text('address', { max: 2000 }) ?? ''
  return {
    code,
    name,
    address,
  }
}

const columnsOf = (input: LocationInput) => ({
    code: input.code,
    name: input.name,
    address: input.address ?? '',
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<LocationRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function locationQueryHandlers(table: ScopedTable<LocationRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, LocationDto[]> = {
    query: ListLocations,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toLocation)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, LocationDto> = {
    query: GetLocation,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Yer bulunamadı.'))
      return toLocation(row)
    },
  }
  return [list, get]
}

export function locationCommandHandlers(table: ScopedTable<LocationRow>) {
  const create: CommandHandlerRegistration<LocationInput, LocationDto> = {
    command: CreateLocation,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readLocationInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: LocationRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toLocation(row)
    },
  }

  const update: CommandHandlerRegistration<LocationInput & { id: string; version: number }, LocationDto> = {
    command: UpdateLocation,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readLocationInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Yer bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toLocation({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteLocation,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Yer bulunamadı.'))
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
