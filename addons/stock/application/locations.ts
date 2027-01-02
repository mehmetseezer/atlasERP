/**
 * Lokasyon ağacı (Modül Kitapçığı stock, "Varlıklar"): depo içinde raf/göz ağacı ve şirket
 * düzeyinde sanal lokasyonlar. Her stok hareketi bir lokasyondan diğerine gider; tedarikçi,
 * müşteri, üretim, fire ve sayım farkı lokasyonları bu çift taraflı kaydın karşı tarafıdır.
 * İskelet `atlas make:entity stock location` ile üretildi.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CreateLocation,
  CreateShelfGrid,
  DeleteLocation,
  GetLocation,
  ListLocations,
  UpdateLocation,
  USER_LOCATION_USAGES,
  type LocationDto,
  type LocationFilter,
  type LocationInput,
  type LocationUsage,
  type ShelfGridInput,
} from '../contracts/index.ts'
import { LOCATION_RESOURCE, READ, WAREHOUSE_MANAGE, type StockDeps } from './deps.ts'
import { MAX_GRID, expandAisles, shelfGrid } from '../domain/shelf-grid.ts'
import type { LocationRow, WarehouseRow } from './rows.ts'

export const CODE = /^[A-Z0-9_-]+$/
const USAGES: readonly LocationUsage[] = [
  'internal',
  'supplier',
  'customer',
  'production',
  'scrap',
  'inventory_loss',
  'transit',
  'quarantine',
]

/** Şirket düzeyindeki sanal lokasyonlar: hareketin karşı tarafı (kural 1, çift taraflı kayıt). */
export const VIRTUAL_LOCATIONS: ReadonlyArray<{ key: LocationUsage; code: string; name: string }> = translated([
  { key: 'supplier', code: 'TEDARIKCI', name: 'Tedarikçiler' },
  { key: 'customer', code: 'MUSTERI', name: 'Müşteriler' },
  { key: 'production', code: 'URETIM', name: 'Üretim' },
  { key: 'scrap', code: 'FIRE', name: 'Fire' },
  { key: 'inventory_loss', code: 'SAYIM-FARKI', name: 'Sayım farkı' },
  { key: 'transit', code: 'TRANSIT', name: 'Transit' },
])
export const VIRTUAL_ROOT = 'SANAL'

export function toLocation(r: LocationRow, warehouses: ReadonlyMap<string, WarehouseRow>): LocationDto {
  return {
    id: r.id,
    warehouseId: r.warehouse_id,
    warehouseCode: r.warehouse_id ? (warehouses.get(r.warehouse_id)?.code ?? null) : null,
    parentId: r.parent_id,
    code: r.code,
    path: r.path,
    name: r.name,
    usage: r.usage,
    isSystem: r.system_key !== null,
    isBlocked: r.is_blocked === 1,
    barcode: r.barcode,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readLocationInput(r: InputReader): LocationInput {
  const warehouseId = r.text('warehouseId', { pattern: ID }) ?? ''
  const parentId = r.text('parentId', { pattern: ID })
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const usage = (r.text('usage', { required: true }) ?? '') as LocationInput['usage']
  if (usage && !(USER_LOCATION_USAGES as readonly string[]).includes(usage))
    r.issues.push({ path: 'usage', message: __('iç lokasyon, karantina ya da transit olmalı') })
  const barcode = r.text('barcode', { max: 64 }) ?? ''
  if (barcode && !/^[\x21-\x7E]+$/.test(barcode))
    r.issues.push({ path: 'barcode', message: __('boşluksuz, yazdırılabilir ASCII') })
  const isBlocked = r.bool('isBlocked') ?? false
  const isActive = r.bool('isActive') ?? true
  return { warehouseId, ...(parentId ? { parentId } : {}), code, name, usage, barcode, isBlocked, isActive }
}

const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])

async function warehouseMap(deps: StockDeps): Promise<Map<string, WarehouseRow>> {
  return new Map((await deps.t.warehouses.find()).map((w) => [w.id, w]))
}

/**
 * Şirketin sanal lokasyonlarını açar (yoksa). İlk depo açılırken çağrılır; tekrar çağrılması
 * zararsızdır. Hareket yazan dilimler karşı tarafı `virtualLocation(key)` ile bulur.
 */
export async function ensureVirtualLocations(deps: StockDeps, ctx: Pick<HandlerContext, 'now' | 'newId' | 'companyId'>) {
  const now = ctx.now().toISOString()
  const base = { company_id: ctx.companyId!, warehouse_id: null, is_blocked: 0, barcode: '', is_active: 1, version: 1, created_at: now, updated_at: now }
  let root = await deps.t.locations.findOne({ system_key: 'virtual', partner_id: null })
  if (!root) {
    root = { ...base, id: ctx.newId(), parent_id: null, code: VIRTUAL_ROOT, path: VIRTUAL_ROOT, name: __('Sanal lokasyonlar'), usage: 'transit', system_key: 'virtual', partner_id: null }
    await deps.t.locations.insert(root)
  }
  for (const v of VIRTUAL_LOCATIONS) {
    if (await deps.t.locations.findOne({ system_key: v.key })) continue
    await deps.t.locations.insert({
      ...base,
      id: ctx.newId(),
      parent_id: root.id,
      code: v.code,
      path: `${VIRTUAL_ROOT}/${v.code}`,
      name: v.name,
      usage: v.key,
      system_key: v.key,
      partner_id: null,
    })
  }
}

async function assertBarcodeFree(deps: StockDeps, barcode: string, selfId?: string) {
  if (!barcode) return
  const clash = await deps.t.locations.findOne({ barcode })
  if (clash && clash.id !== selfId) throw invalid('barcode', __('bu barkod {path} lokasyonunda kullanılıyor', { path: clash.path }))
}

/** Üst lokasyonu çözer: aynı depodan, kendisi ya da altı olmayan bir lokasyon. */
async function resolveParent(deps: StockDeps, w: WarehouseRow, parentId: string | undefined, selfId?: string) {
  const parent = await deps.t.locations.findOne({ id: parentId ?? w.stock_location_id })
  if (!parent || parent.warehouse_id !== w.id) throw invalid('parentId', __('üst lokasyon bu depoda olmalı'))
  if (selfId) {
    for (let p: LocationRow | undefined = parent; p; p = p.parent_id ? await deps.t.locations.findOne({ id: p.parent_id }) : undefined)
      if (p.id === selfId) throw invalid('parentId', __('lokasyon kendi altına taşınamaz'))
  }
  return parent
}

export function locationQueryHandlers(deps: StockDeps) {
  const list: QueryHandlerRegistration<LocationFilter, LocationDto[]> = {
    query: ListLocations,
    access: READ,
    validate(input) {
      const r = new InputReader(input ?? {})
      const warehouseId = r.text('warehouseId', { pattern: ID })
      const usages = r.list('usages') as LocationUsage[]
      if (usages.some((u) => !USAGES.includes(u))) r.issues.push({ path: 'usages', message: __('bilinmeyen lokasyon türü') })
      r.done()
      return { ...(warehouseId ? { warehouseId } : {}), ...(usages.length ? { usages } : {}) }
    },
    async handle(input) {
      const warehouses = await warehouseMap(deps)
      const rows = await deps.t.locations.find(input.warehouseId ? { warehouse_id: input.warehouseId } : {}, {
        orderBy: [['path', 'asc']],
      })
      return rows
        .filter((r) => !input.usages || input.usages.includes(r.usage))
        .filter((r) => r.system_key !== 'virtual')
        .map((r) => toLocation(r, warehouses))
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
      const row = await deps.t.locations.findOne({ id: input.id })
      if (!row || row.system_key === 'virtual') throw new NotFoundError(__('Lokasyon bulunamadı.'))
      return toLocation(row, await warehouseMap(deps))
    },
  }
  return [list, get]
}

export function locationCommandHandlers(deps: StockDeps) {
  const create: CommandHandlerRegistration<LocationInput, LocationDto> = {
    command: CreateLocation,
    access: WAREHOUSE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const value = readLocationInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const w = input.warehouseId ? await deps.t.warehouses.findOne({ id: input.warehouseId }) : undefined
      if (!w) throw invalid('warehouseId', __('depo seçin'))
      const parent = await resolveParent(deps, w, input.parentId)
      const path = `${parent.path}/${input.code}`
      if (await deps.t.locations.findOne({ path })) throw invalid('code', `${path} zaten var`)
      await assertBarcodeFree(deps, input.barcode ?? '')
      const now = ctx.now().toISOString()
      const row: LocationRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        warehouse_id: w.id,
        parent_id: parent.id,
        code: input.code,
        path,
        name: input.name,
        usage: input.usage,
        system_key: null,
        partner_id: null,
        is_blocked: input.isBlocked ? 1 : 0,
        barcode: input.barcode ?? '',
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.t.locations.insert(row)
      ctx.audit.resource(LOCATION_RESOURCE, row.id)
      return toLocation(row, new Map([[w.id, w]]))
    },
  }

  const update: CommandHandlerRegistration<LocationInput & { id: string; version: number }, LocationDto> = {
    command: UpdateLocation,
    access: WAREHOUSE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readLocationInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.t.locations.lockForUpdate({ id: input.id })
      if (!before || before.system_key === 'virtual') throw new NotFoundError(__('Lokasyon bulunamadı.'))
      await assertBarcodeFree(deps, input.barcode ?? '', before.id)
      const common = {
        name: input.name,
        barcode: input.barcode ?? '',
        is_blocked: input.isBlocked ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      let patch: Partial<LocationRow> = common
      if (before.system_key === null) {
        if (input.warehouseId !== before.warehouse_id) throw invalid('warehouseId', __('lokasyonun deposu değiştirilemez'))
        const w = (await deps.t.warehouses.findOne({ id: before.warehouse_id! }))!
        const parent = await resolveParent(deps, w, input.parentId, before.id)
        const path = `${parent.path}/${input.code}`
        if (path !== before.path) {
          if (await deps.t.locations.count({ parent_id: before.id }))
            throw invalid('code', __('alt lokasyonu olan lokasyonun kodu ve üstü değiştirilemez'))
          if (await deps.t.locations.findOne({ path })) throw invalid('code', `${path} zaten var`)
        }
        patch = { ...common, parent_id: parent.id, code: input.code, path, usage: input.usage, is_active: input.isActive === false ? 0 : 1 }
      }
      const version = await deps.t.locations.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(LOCATION_RESOURCE, before.id)
      return toLocation({ ...before, ...patch, version }, await warehouseMap(deps))
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteLocation,
    access: WAREHOUSE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await deps.t.locations.lockForUpdate({ id: input.id })
      if (!row || row.system_key === 'virtual') throw new NotFoundError(__('Lokasyon bulunamadı.'))
      if (row.system_key !== null) throw new ConflictError(__('Sistem lokasyonu silinemez.'))
      if (await deps.t.locations.count({ parent_id: row.id }))
        throw new ConflictError(__('Alt lokasyonu olan lokasyon silinemez; önce alt lokasyonları silin.'))
      await deps.t.locations.delete({ id: row.id })
      ctx.audit.resource(LOCATION_RESOURCE, row.id)
    },
  }

  const grid: CommandHandlerRegistration<ShelfGridInput, { created: number; skipped: number }> = {
    command: CreateShelfGrid,
    access: WAREHOUSE_MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
      const parentId = r.text('parentId', { pattern: ID })
      const aisles = r.text('aisles', { max: 200 }) ?? ''
      const racks = r.int('racks', { required: true, min: 1, max: 999 }) ?? 1
      const levels = r.int('levels', { required: true, min: 1, max: 99 }) ?? 1
      const barcodes = r.bool('barcodes') ?? false
      const names = expandAisles(aisles)
      if (!names) r.issues.push({ path: 'aisles', message: __('A-C ya da A, B, D biçiminde yazın') })
      else if (Math.max(1, names.length) * racks * levels > MAX_GRID) r.issues.push({ path: 'racks', message: __('tek seferde en çok {max} göz açılır', { max: MAX_GRID }) })
      r.done()
      return { warehouseId, ...(parentId ? { parentId } : {}), aisles, racks, levels, barcodes }
    },
    async handle(input, ctx) {
      const w = await deps.t.warehouses.findOne({ id: input.warehouseId })
      if (!w) throw invalid('warehouseId', __('depo seçin'))
      const parent = await resolveParent(deps, w, input.parentId)
      const rows = await deps.t.locations.find()
      const paths = new Set(rows.map((l) => l.path))
      const barcodes = new Set(rows.map((l) => l.barcode))
      const now = ctx.now().toISOString()
      let created = 0
      let skipped = 0
      for (const cell of shelfGrid(expandAisles(input.aisles)!, input.racks, input.levels)) {
        const path = `${parent.path}/${cell.code}`
        if (paths.has(path)) {
          skipped++
          continue
        }
        const barcode = `${w.code}-${cell.code}`
        await deps.t.locations.insert({
          id: ctx.newId(),
          company_id: ctx.companyId!,
          warehouse_id: w.id,
          parent_id: parent.id,
          code: cell.code,
          path,
          name: [cell.aisle && __('{aisle} koridoru', { aisle: cell.aisle }), __('{rack}. raf', { rack: cell.rack }), input.levels > 1 && __('{level}. göz', { level: cell.level })].filter(Boolean).join(', '),
          usage: 'internal',
          system_key: null,
          partner_id: null,
          is_blocked: 0,
          barcode: input.barcodes && !barcodes.has(barcode) ? barcode : '',
          is_active: 1,
          version: 1,
          created_at: now,
          updated_at: now,
        })
        created++
      }
      ctx.audit.resource(LOCATION_RESOURCE, parent.id)
      return { created, skipped }
    },
  }

  return [create, update, remove, grid]
}
