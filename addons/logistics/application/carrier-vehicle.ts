/**
 * Dış araçlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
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
  CreateCarrierVehicle,
  DeleteCarrierVehicle,
  GetCarrierVehicle,
  ListCarrierVehicles,
  PageCarrierVehicles,
  UpdateCarrierVehicle,
  type CarrierVehicleOwnership,
  type CarrierVehicleBody,
  type CarrierVehicleDto,
  type CarrierVehicleInput,
} from '../contracts/index.ts'
import { normalizePlate } from '../domain/plate.ts'

import type { RecordRules } from './rules.ts'

export type CarrierVehicleRow = {
  id: string
  company_id: string
  plate: string
  carrier_id: string
  ownership: string
  owner_name: string
  body: string | null
  trailer_plate: string
  capacity_kg: number | null
  active: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.carrier-vehicle.read' } as const
const CREATE = { permission: 'logistics.carrier-vehicle.create' } as const
const UPDATE = { permission: 'logistics.carrier-vehicle.update' } as const
const DELETE = { permission: 'logistics.carrier-vehicle.delete' } as const
const RESOURCE = 'logistics.carrier-vehicle'

export function toCarrierVehicle(r: CarrierVehicleRow): CarrierVehicleDto {
  return {
    id: r.id,
    plate: r.plate,
    carrierId: r.carrier_id,
    ownership: r.ownership as CarrierVehicleOwnership,
    ownerName: r.owner_name,
    body: r.body as CarrierVehicleBody | null,
    trailerPlate: r.trailer_plate,
    capacityKg: r.capacity_kg,
    active: r.active === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCarrierVehicleInput(r: InputReader): CarrierVehicleInput {
  const given = r.text('plate', { required: true, max: 30 }) ?? ''
  const plate = normalizePlate(given)
  if (given && !plate) r.issues.push({ path: 'plate', message: __('geçerli bir plaka yazın') })
  const carrierId = r.text('carrierId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const ownership = r.text('ownership', { required: true, pattern: /^(own|company|rented|unknown)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const ownerName = r.text('ownerName', { max: 200 }) ?? ''
  const body = r.text('body', { pattern: /^(van|pickup|truck|long_truck|semi|lowbed|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const trailerPlate = normalizePlate(r.text('trailerPlate', { max: 30 }) ?? '')
  const capacityKg = r.int('capacityKg', { min: 0 })
  const active = r.bool('active') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    plate,
    carrierId: carrierId as string,
    ownership: ownership as CarrierVehicleOwnership,
    ownerName,
    ...(body !== undefined ? { body: body as CarrierVehicleBody } : {}),
    trailerPlate,
    ...(capacityKg !== undefined ? { capacityKg } : {}),
    active,
    notes,
  }
}

const columnsOf = (input: CarrierVehicleInput) => ({
    plate: input.plate,
    carrier_id: input.carrierId,
    ownership: input.ownership,
    owner_name: input.ownerName ?? '',
    body: input.body ?? null,
    trailer_plate: input.trailerPlate ?? '',
    capacity_kg: input.capacityKg ?? null,
    active: input.active ? 1 : 0,
    notes: input.notes ?? '',
})

/** Plaka şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<CarrierVehicleRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ plate: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'plate', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/carrier-vehicle-refs.ts). */
export interface CarrierVehicleRefs {
  carrierId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: CarrierVehicleRefs, input: CarrierVehicleInput, before?: CarrierVehicleRow) {
  const links = [
    { path: 'carrierId', value: input.carrierId, old: before?.carrier_id, find: refs.carrierId },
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

export function carrierVehicleQueryHandlers(table: ScopedTable<CarrierVehicleRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CarrierVehicleDto[]> = {
    query: ListCarrierVehicles,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['plate', 'asc']] })).map(toCarrierVehicle)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<CarrierVehicleDto>> = {
    query: PageCarrierVehicles,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['plate', 'asc']] },
        grid,
        { plate: 'plate', carrierId: 'carrier_id', ownerName: 'owner_name', trailerPlate: 'trailer_plate' }
      )
      return { ...found, rows: found.rows.map(toCarrierVehicle) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CarrierVehicleDto> = {
    query: GetCarrierVehicle,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Dış araç bulunamadı.'))
      return toCarrierVehicle(row)
    },
  }
  return [list, page, get]
}

export function carrierVehicleCommandHandlers(table: ScopedTable<CarrierVehicleRow>, refs: CarrierVehicleRefs, rules: RecordRules<CarrierVehicleInput, CarrierVehicleRow> = {}) {
  const create: CommandHandlerRegistration<CarrierVehicleInput, CarrierVehicleDto> = {
    command: CreateCarrierVehicle,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readCarrierVehicleInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.plate)
      await assertRefs(refs, input)
      const derived = await rules.write?.(input, ctx)
      const now = ctx.now().toISOString()
      const row: CarrierVehicleRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toCarrierVehicle(row)
    },
  }

  const update: CommandHandlerRegistration<CarrierVehicleInput & { id: string; version: number }, CarrierVehicleDto> = {
    command: UpdateCarrierVehicle,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCarrierVehicleInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Dış araç bulunamadı.'))
      await assertUnique(table, input.plate, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write?.(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: CarrierVehicleRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id)
      return toCarrierVehicle(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCarrierVehicle,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Dış araç bulunamadı.'))
      await rules.remove?.(row, ctx)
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
