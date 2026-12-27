/**
 * Araç markaları ve modelleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, __ } from '@atlas/kernel'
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
  CreateVehicleModel,
  DeleteVehicleModel,
  GetVehicleModel,
  ListVehicleModels,
  PageVehicleModels,
  UpdateVehicleModel,
  type VehicleModelBody,
  type VehicleModelDto,
  type VehicleModelInput,
} from '../contracts/index.ts'

export type VehicleModelRow = {
  id: string
  company_id: string
  brand: string
  name: string
  body: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.vehicle-model.read' } as const
const CREATE = { permission: 'fleet.vehicle-model.create' } as const
const UPDATE = { permission: 'fleet.vehicle-model.update' } as const
const DELETE = { permission: 'fleet.vehicle-model.delete' } as const
const RESOURCE = 'fleet.vehicle-model'


export function toVehicleModel(r: VehicleModelRow): VehicleModelDto {
  return {
    id: r.id,
    brand: r.brand,
    name: r.name,
    body: r.body as VehicleModelBody,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readVehicleModelInput(r: InputReader): VehicleModelInput {
  const brand = r.text('brand', { required: true, max: 200 }) ?? ''
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const body = r.text('body', { required: true, pattern: /^(car|van|minibus|bus|truck|motorcycle|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const active = r.bool('active') ?? true
  return {
    brand,
    name,
    body: body as VehicleModelBody,
    active,
  }
}

const columnsOf = (input: VehicleModelInput) => ({
    brand: input.brand,
    name: input.name,
    body: input.body,
    active: input.active ? 1 : 0,
})

export function vehicleModelQueryHandlers(table: ScopedTable<VehicleModelRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, VehicleModelDto[]> = {
    query: ListVehicleModels,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['brand', 'asc']] })).map(toVehicleModel)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<VehicleModelDto>> = {
    query: PageVehicleModels,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['brand', 'asc']] },
        grid,
        { brand: 'brand', name: 'name' }
      )
      return { ...found, rows: found.rows.map(toVehicleModel) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, VehicleModelDto> = {
    query: GetVehicleModel,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Araç modeli bulunamadı.'))
      return toVehicleModel(row)
    },
  }
  return [list, page, get]
}

export function vehicleModelCommandHandlers(table: ScopedTable<VehicleModelRow>) {
  const create: CommandHandlerRegistration<VehicleModelInput, VehicleModelDto> = {
    command: CreateVehicleModel,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readVehicleModelInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const row: VehicleModelRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toVehicleModel(row)
    },
  }

  const update: CommandHandlerRegistration<VehicleModelInput & { id: string; version: number }, VehicleModelDto> = {
    command: UpdateVehicleModel,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readVehicleModelInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Araç modeli bulunamadı.'))
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toVehicleModel({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteVehicleModel,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Araç modeli bulunamadı.'))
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
