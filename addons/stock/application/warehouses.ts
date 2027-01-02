/**
 * Depolar (Modül Kitapçığı stock, "Varlıklar"). Depo açılırken ana iç lokasyonu (kod = depo
 * kodu) ve şirketin sanal lokasyonları açılır. Kabul ve sevk bir, iki ya da üç adımda
 * yürür (ADR-0043). İskelet `atlas make:entity stock warehouse` ile üretildi.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateWarehouse,
  DeleteWarehouse,
  GetWarehouse,
  ListWarehouses,
  UpdateWarehouse,
  type WarehouseDto,
  type WarehouseInput,
  type WarehouseType,
} from '../contracts/index.ts'
import { LOCATION_RESOURCE, READ, WAREHOUSE_MANAGE, WAREHOUSE_RESOURCE, type StockDeps } from './deps.ts'
import { CODE, VIRTUAL_ROOT, ensureVirtualLocations } from './locations.ts'
import type { WarehouseRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const TYPES: readonly WarehouseType[] = ['main', 'store', 'transit', 'consignment']
export function toWarehouse(r: WarehouseRow, locationCount = 0): WarehouseDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    type: r.type,
    address: r.address,
    deliverySteps: r.delivery_steps,
    receiptSteps: r.receipt_steps,
    stockLocationId: r.stock_location_id,
    locationCount,
    managerUserId: r.manager_user_id,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readWarehouseInput(r: InputReader): WarehouseInput {
  const code = (r.text('code', { required: true, max: 10 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  if (code === VIRTUAL_ROOT) r.issues.push({ path: 'code', message: __('{VIRTUAL_ROOT} sanal lokasyonlara ayrılmıştır', { VIRTUAL_ROOT }) })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const type = (r.text('type') ?? 'main') as WarehouseType
  if (!TYPES.includes(type)) r.issues.push({ path: 'type', message: __('ana, mağaza, transit ya da konsinye olmalı') })
  const address = r.text('address', { max: 2000 }) ?? ''
  const deliverySteps = r.int('deliverySteps', { min: 1, max: 3 })
  const receiptSteps = r.int('receiptSteps', { min: 1, max: 3 })
  const managerUserId = r.has('managerUserId') ? (r.text('managerUserId', { pattern: ID }) ?? '') : undefined
  const isActive = r.bool('isActive') ?? true
  return { ...(managerUserId === undefined ? {} : { managerUserId }), code, name, type, address, ...(deliverySteps ? { deliverySteps } : {}), ...(receiptSteps ? { receiptSteps } : {}), isActive }
}

/** Adım sayısı verilmezse yeni depoda stok ayarındaki varsayılan, güncellemede depodaki değer kullanılır. */
const columnsOf = (input: WarehouseInput, steps: Pick<WarehouseRow, 'delivery_steps' | 'receipt_steps'> & { readonly manager_user_id?: string | null }) => ({
  manager_user_id: input.managerUserId === undefined ? (steps.manager_user_id ?? null) : input.managerUserId || null,
  name: input.name,
  type: input.type,
  address: input.address ?? '',
  delivery_steps: input.deliverySteps ?? steps.delivery_steps,
  receipt_steps: input.receiptSteps ?? steps.receipt_steps,
  is_active: input.isActive === false ? 0 : 1,
})

const validateId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function warehouseQueryHandlers(deps: StockDeps) {
  const count = async (id: string) => deps.t.locations.count({ warehouse_id: id })
  const list: QueryHandlerRegistration<{ activeOnly?: boolean }, WarehouseDto[]> = {
    query: ListWarehouses,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const activeOnly = r.bool('activeOnly') ?? false
      r.done()
      return { activeOnly }
    },
    async handle(input) {
      const rows = await deps.t.warehouses.find(input.activeOnly ? { is_active: 1 } : {}, { orderBy: [['code', 'asc']] })
      return Promise.all(rows.map(async (w) => toWarehouse(w, await count(w.id))))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, WarehouseDto> = {
    query: GetWarehouse,
    access: READ,
    validate: validateId,
    async handle(input) {
      const row = await deps.t.warehouses.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Depo bulunamadı.'))
      return toWarehouse(row, await count(row.id))
    },
  }
  return [list, get]
}

export function warehouseCommandHandlers(deps: StockDeps) {
  const create: CommandHandlerRegistration<WarehouseInput, WarehouseDto> = {
    command: CreateWarehouse,
    access: WAREHOUSE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const value = readWarehouseInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      if (await deps.t.warehouses.findOne({ code: input.code }))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
      if (await deps.t.locations.findOne({ path: input.code }))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kodla bir lokasyon var') }])
      await ensureVirtualLocations(deps, ctx)
      const now = ctx.now().toISOString()
      const id = ctx.newId()
      const locationId = ctx.newId()
      const row: WarehouseRow = {
        id,
        company_id: ctx.companyId!,
        code: input.code,
        ...columnsOf(input, await loadSettings(deps)),
        stock_location_id: locationId,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.warehouses.insert(row)
      await deps.t.locations.insert({
        id: locationId,
        company_id: ctx.companyId!,
        warehouse_id: id,
        parent_id: null,
        code: input.code,
        path: input.code,
        name: input.name,
        usage: 'internal',
        system_key: 'stock',
        partner_id: null,
        is_blocked: 0,
        barcode: '',
        is_active: 1,
        version: 1,
        created_at: now,
        updated_at: now,
      })
      ctx.audit.resource(WAREHOUSE_RESOURCE, id)
      ctx.audit.resource(LOCATION_RESOURCE, locationId)
      return toWarehouse(row, 1)
    },
  }

  const update: CommandHandlerRegistration<WarehouseInput & { id: string; version: number }, WarehouseDto> = {
    command: UpdateWarehouse,
    access: WAREHOUSE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readWarehouseInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.t.warehouses.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Depo bulunamadı.'))
      if (input.code !== before.code)
        throw new ValidationError(__('Geçersiz girdi'), [
          { path: 'code', message: __('depo kodu değiştirilemez (lokasyon yolları bu koda bağlı)') },
        ])
      const patch = { ...columnsOf(input, before), updated_at: ctx.now().toISOString() }
      const version = await deps.t.warehouses.updateVersioned({ id: before.id }, input.version, patch)
      if (input.name !== before.name)
        await deps.t.locations.update({ id: before.stock_location_id }, { name: input.name, updated_at: patch.updated_at })
      ctx.audit.resource(WAREHOUSE_RESOURCE, before.id)
      return toWarehouse({ ...before, ...patch, version }, await deps.t.locations.count({ warehouse_id: before.id }))
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteWarehouse,
    access: WAREHOUSE_MANAGE,
    validate: validateId,
    async handle(input, ctx) {
      const row = await deps.t.warehouses.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Depo bulunamadı.'))
      if ((await deps.t.locations.count({ warehouse_id: row.id })) > 1)
        throw new ConflictError(__('Lokasyonu olan depo silinemez; lokasyonları silin ya da depoyu pasife alın.'))
      await deps.t.locations.delete({ warehouse_id: row.id })
      await deps.t.warehouses.delete({ id: row.id })
      ctx.audit.resource(WAREHOUSE_RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
