/**
 * Araçlar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  matchesAny,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateVehicle,
  DeleteVehicle,
  GetVehicle,
  ListVehicles,
  PageVehicles,
  UpdateVehicle,
  ServiceVehicle,
  ActivateVehicle,
  DeactivateVehicle,
  SellVehicle,
  VehicleMachine,
  type VehicleStatus,
  type VehicleFuelType,
  type VehicleUsage,
  type VehicleOwnership,
  type VehicleDto,
  type VehicleInput,
} from '../contracts/index.ts'
import { normalizePlate } from '../domain/plate.ts'
import type { RecordRules } from './rules.ts'

export type VehicleRow = {
  id: string
  company_id: string
  plate: string
  model_id: string
  year: number | null
  capacity_kg: number | null
  fuel_type: string
  usage: string
  vin: string
  engine_no: string
  registration_no: string
  registered_on: string | null
  ownership: string
  lessor_id: string
  contract_start: string | null
  contract_end: string | null
  monthly_rent: string | null
  asset_id: string
  department_id: string
  manager_id: string | null
  driver_id: string | null
  driver_user_id: string | null
  odometer: number | null
  total_km: number | null
  sold_on: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.vehicle.read' } as const
const CREATE = { permission: 'fleet.vehicle.create' } as const
const UPDATE = { permission: 'fleet.vehicle.update' } as const
const DELETE = { permission: 'fleet.vehicle.delete' } as const
const RESOURCE = 'fleet.vehicle'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toVehicle(r: VehicleRow): VehicleDto {
  return {
    id: r.id,
    plate: r.plate,
    modelId: r.model_id,
    year: r.year,
    capacityKg: r.capacity_kg,
    fuelType: r.fuel_type as VehicleFuelType,
    usage: r.usage as VehicleUsage,
    vin: r.vin,
    engineNo: r.engine_no,
    registrationNo: r.registration_no,
    registeredOn: r.registered_on,
    ownership: r.ownership as VehicleOwnership,
    lessorId: r.lessor_id,
    contractStart: r.contract_start,
    contractEnd: r.contract_end,
    monthlyRent: r.monthly_rent,
    assetId: r.asset_id,
    departmentId: r.department_id,
    managerId: r.manager_id,
    driverId: r.driver_id,
    driverUserId: r.driver_user_id,
    odometer: r.odometer,
    totalKm: r.total_km,
    soldOn: r.sold_on,
    notes: r.notes,
    status: r.status as VehicleStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readVehicleInput(r: InputReader): VehicleInput {
  const plate = normalizePlate(r.text('plate', { required: true, max: 30 }) ?? '')
  if (r.text('plate') && !CODE.test(plate)) r.issues.push({ path: 'plate', message: __('harf ve rakam içermeli') })
  const modelId = r.text('modelId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const year = r.int('year', { min: 1950, max: 2100 })
  const capacityKg = r.int('capacityKg', { min: 0 })
  const fuelType = r.text('fuelType', { required: true, pattern: /^(diesel|gasoline|lpg|hybrid|electric)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const usage = r.text('usage', { required: true, pattern: /^(private|commercial)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const vin = r.text('vin', { max: 200 }) ?? ''
  const engineNo = r.text('engineNo', { max: 200 }) ?? ''
  const registrationNo = r.text('registrationNo', { max: 200 }) ?? ''
  const registeredOn = r.text('registeredOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const ownership = r.text('ownership', { required: true, pattern: /^(owned|rented|leasing)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const lessorId = r.text('lessorId', { max: 200 }) ?? ''
  const contractStart = r.text('contractStart', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const contractEnd = r.text('contractEnd', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const monthlyRent = r.text('monthlyRent', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('monthlyRent', monthlyRent, { min: '0' })
  const assetId = r.text('assetId', { max: 200 }) ?? ''
  const departmentId = r.text('departmentId', { max: 200 }) ?? ''
  const managerId = r.text('managerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    lessorId: ['rented', 'leasing'].includes(ownership ?? ''),
    contractStart: ['rented', 'leasing'].includes(ownership ?? ''),
    contractEnd: ['rented', 'leasing'].includes(ownership ?? ''),
    monthlyRent: ['rented', 'leasing'].includes(ownership ?? ''),
    assetId: ['owned'].includes(ownership ?? ''),
  }
  if (shown.contractStart && !contractStart) r.issues.push({ path: 'contractStart', message: __('zorunlu') })
  return {
    plate,
    modelId: modelId as string,
    ...(year !== undefined ? { year } : {}),
    ...(capacityKg !== undefined ? { capacityKg } : {}),
    fuelType: fuelType as VehicleFuelType,
    usage: usage as VehicleUsage,
    vin,
    engineNo,
    registrationNo,
    ...(registeredOn !== undefined ? { registeredOn } : {}),
    ownership: ownership as VehicleOwnership,
    lessorId: shown.lessorId ? lessorId : '',
    ...(shown.contractStart && contractStart !== undefined ? { contractStart } : {}),
    ...(shown.contractEnd && contractEnd !== undefined ? { contractEnd } : {}),
    ...(shown.monthlyRent && monthlyRent !== undefined ? { monthlyRent } : {}),
    assetId: shown.assetId ? assetId : '',
    departmentId,
    ...(managerId !== undefined ? { managerId } : {}),
    notes,
  }
}

const columnsOf = (input: VehicleInput) => ({
    plate: input.plate,
    model_id: input.modelId,
    year: input.year ?? null,
    capacity_kg: input.capacityKg ?? null,
    fuel_type: input.fuelType,
    usage: input.usage,
    vin: input.vin ?? '',
    engine_no: input.engineNo ?? '',
    registration_no: input.registrationNo ?? '',
    registered_on: input.registeredOn ?? null,
    ownership: input.ownership,
    lessor_id: input.lessorId ?? '',
    contract_start: input.contractStart ?? null,
    contract_end: input.contractEnd ?? null,
    monthly_rent: input.monthlyRent ?? null,
    asset_id: input.assetId ?? '',
    department_id: input.departmentId ?? '',
    manager_id: input.managerId ?? null,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends VehicleInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Plaka şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<VehicleRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ plate: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'plate', message: __('bu plakada araç var') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/vehicle-refs.ts). */
export interface VehicleRefs {
  modelId(id: string): Promise<unknown>
  managerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: VehicleRefs, input: VehicleInput, before?: VehicleRow) {
  const links = [
    { path: 'modelId', value: input.modelId, old: before?.model_id, find: refs.modelId },
    { path: 'managerId', value: input.managerId, old: before?.manager_id, find: refs.managerId },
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

const READ_ALL = 'fleet.vehicle.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": fleet.vehicle.read-all izni olmayan kullanıcı yalnızca kendisinin kayıtları
 * görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function vehicleScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<VehicleRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ driver_user_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleVehicle(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<VehicleRow, 'driver_user_id'>) => boolean> {
  const scope = await vehicleScope(ctx)
  return (row) => matchesAny<VehicleRow>(scope, row)
}

/** Geçmişte görünen alan farkı */
export const vehicleChanges = (before: VehicleRow, after: VehicleRow) =>
  auditDiff({ ...toVehicle(before) }, { ...toVehicle(after) }, ['plate', 'modelId', 'year', 'capacityKg', 'fuelType', 'usage', 'vin', 'engineNo', 'registrationNo', 'registeredOn', 'ownership', 'lessorId', 'contractStart', 'contractEnd', 'monthlyRent', 'assetId', 'departmentId', 'managerId', 'driverId', 'driverUserId', 'odometer', 'totalKm', 'soldOn', 'notes', 'status'])

const statusLabel = (id: string) => VehicleMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: VehicleRow) {
  if (!(VehicleMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: VehicleRow) {
  if (row.status !== VehicleMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(VehicleMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof VehicleMachine.transitions)[number]['id'], (r: InputReader) => Partial<VehicleRow>>> = {
  'sell': (r) => {
    const soldOn = r.text('soldOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
    return {
      sold_on: soldOn as string,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<VehicleRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
type Check = (ctx: HandlerContext, before: VehicleRow, asked: Partial<VehicleRow>) => Promise<void>
function transition(
  table: ScopedTable<VehicleRow>,
  command: CommandHandlerRegistration<StepInput, VehicleDto>['command'],
  id: (typeof VehicleMachine.transitions)[number]['id'],
  check?: Check
): CommandHandlerRegistration<StepInput, VehicleDto> {
  const step = VehicleMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `fleet.vehicle.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const asked = ASKED[id]?.(r)
      r.done()
      return { id: recordId, version, ...(asked ? { asked } : {}) }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleVehicle(ctx))(before)) throw new NotFoundError(__('Araç bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      await check?.(ctx, before, input.asked ?? {})
      const patch = { ...input.asked, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: VehicleRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, vehicleChanges(before, after))
      return toVehicle(after)
    },
  }
}

export function vehicleQueryHandlers(table: ScopedTable<VehicleRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, VehicleDto[]> = {
    query: ListVehicles,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['plate', 'asc']] })).filter(await visibleVehicle(ctx)).map(toVehicle)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<VehicleDto>> = {
    query: PageVehicles,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await vehicleScope(ctx)], views: { mine: [{ driver_user_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(VehicleMachine) } }] }, orderBy: [['plate', 'asc']] },
        grid,
        { plate: 'plate', modelId: 'model_id', vin: 'vin' }
      )
      return { ...found, rows: found.rows.map(toVehicle) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, VehicleDto> = {
    query: GetVehicle,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleVehicle(ctx))(row)) throw new NotFoundError(__('Araç bulunamadı.'))
      return toVehicle(row)
    },
  }
  return [list, page, get]
}

export function vehicleCommandHandlers(table: ScopedTable<VehicleRow>, refs: VehicleRefs, rules: RecordRules<VehicleInput, VehicleRow>, assertSellable: Check) {
  const create: CommandHandlerRegistration<VehicleInput, VehicleDto> = {
    command: CreateVehicle,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readVehicleInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.plate)
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: VehicleRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        driver_id: null,
        driver_user_id: null,
        odometer: null,
        total_km: null,
        sold_on: null,
        status: VehicleMachine.initial,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toVehicle(row)
    },
  }

  const update: CommandHandlerRegistration<VehicleInput & { id: string; version: number }, VehicleDto> = {
    command: UpdateVehicle,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readVehicleInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleVehicle(ctx))(before)) throw new NotFoundError(__('Araç bulunamadı.'))
      assertEditable(before)
      await assertUnique(table, input.plate, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: VehicleRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, vehicleChanges(before, after))
      return toVehicle(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteVehicle,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleVehicle(ctx))(row)) throw new NotFoundError(__('Araç bulunamadı.'))
      assertDeletable(row)
      await rules.remove?.(row, ctx)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      await rules.removed?.(row, ctx)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, ServiceVehicle, 'service'), transition(table, ActivateVehicle, 'activate'), transition(table, DeactivateVehicle, 'deactivate'), transition(table, SellVehicle, 'sell', assertSellable)]
}
