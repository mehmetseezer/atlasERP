/**
 * Servis türleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateServiceType,
  DeleteServiceType,
  GetServiceType,
  ListServiceTypes,
  UpdateServiceType,
  DefaultServiceTypes,
  LoadDefaultServiceTypes,
  type ServiceTypeDto,
  type ServiceTypeInput,
} from '../contracts/index.ts'

export type ServiceTypeRow = {
  id: string
  company_id: string
  code: string
  name: string
  interval_km: number | null
  interval_months: number | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.service-type.read' } as const
const CREATE = { permission: 'fleet.service-type.create' } as const
const UPDATE = { permission: 'fleet.service-type.update' } as const
const DELETE = { permission: 'fleet.service-type.delete' } as const
const RESOURCE = 'fleet.service-type'
const CODE = /^[A-Z0-9_-]+$/

export function toServiceType(r: ServiceTypeRow): ServiceTypeDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    intervalKm: r.interval_km,
    intervalMonths: r.interval_months,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readServiceTypeInput(r: InputReader): ServiceTypeInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const intervalKm = r.int('intervalKm', { min: 1, max: 1000000 })
  const intervalMonths = r.int('intervalMonths', { min: 1, max: 120 })
  const active = r.bool('active') ?? true
  return {
    code,
    name,
    ...(intervalKm !== undefined ? { intervalKm } : {}),
    ...(intervalMonths !== undefined ? { intervalMonths } : {}),
    active,
  }
}

const columnsOf = (input: ServiceTypeInput) => ({
    code: input.code,
    name: input.name,
    interval_km: input.intervalKm ?? null,
    interval_months: input.intervalMonths ?? null,
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<ServiceTypeRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

export function serviceTypeQueryHandlers(table: ScopedTable<ServiceTypeRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ServiceTypeDto[]> = {
    query: ListServiceTypes,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toServiceType)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ServiceTypeDto> = {
    query: GetServiceType,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Servis türü bulunamadı.'))
      return toServiceType(row)
    },
  }
  return [list, get]
}

export function serviceTypeCommandHandlers(table: ScopedTable<ServiceTypeRow>) {
  const create: CommandHandlerRegistration<ServiceTypeInput, ServiceTypeDto> = {
    command: CreateServiceType,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readServiceTypeInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: ServiceTypeRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toServiceType(row)
    },
  }

  const update: CommandHandlerRegistration<ServiceTypeInput & { id: string; version: number }, ServiceTypeDto> = {
    command: UpdateServiceType,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readServiceTypeInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Servis türü bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toServiceType({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteServiceType,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Servis türü bulunamadı.'))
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
    command: LoadDefaultServiceTypes,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultServiceTypes) {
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
