/**
 * Sabit kıymetler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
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
  CreateAsset,
  DeleteAsset,
  GetAsset,
  ListAssets,
  UpdateAsset,
  CommissionAsset,
  FindAssets,
  AssetMachine,
  PageAssets,
  type AssetStatus,
  type AssetMethod,
  type AssetDto,
  type AssetFilter,
  type AssetInput,
} from '../contracts/index.ts'
import { signalAsset } from './asset-signals.ts'
import { assertAssetRules, assertInServiceRules, postedLines, replan } from './schedule.ts'
import { loadSettings } from './settings.ts'
import type { AssetRow, ScheduleTables } from './rows.ts'

export type { AssetRow } from './rows.ts'

const READ = { permission: 'assets.asset.read' } as const
const CREATE = { permission: 'assets.asset.create' } as const
const UPDATE = { permission: 'assets.asset.update' } as const
const DELETE = { permission: 'assets.asset.delete' } as const
const RESOURCE = 'assets.asset'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toAsset(r: AssetRow): AssetDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    classId: r.class_id,
    acquisitionDate: r.acquisition_date,
    inServiceDate: r.in_service_date,
    acquisitionCost: r.acquisition_cost,
    salvageValue: r.salvage_value,
    costAdjustment: r.cost_adjustment,
    accumulatedAdjustment: r.accumulated_adjustment,
    usefulLifeMonths: r.useful_life_months,
    method: r.method as AssetMethod | null,
    isPassengerCar: r.is_passenger_car === 1,
    prorata: r.prorata === 1,
    locationId: r.location_id,
    custodianUserId: r.custodian_user_id,
    costCenter: r.cost_center,
    serialNo: r.serial_no,
    barcode: r.barcode,
    vendorBillId: r.vendor_bill_id,
    warrantyUntil: r.warranty_until,
    notes: r.notes,
    status: r.status as AssetStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readAssetInput(r: InputReader): AssetInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const classId = r.text('classId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const acquisitionDate = r.text('acquisitionDate', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const inServiceDate = r.text('inServiceDate', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const acquisitionCost = r.text('acquisitionCost', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const salvageValue = r.text('salvageValue', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const usefulLifeMonths = r.int('usefulLifeMonths', { min: 0 })
  const method = r.text('method', { pattern: /^(straight|declining)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const isPassengerCar = r.bool('isPassengerCar') ?? false
  const prorata = r.bool('prorata')
  const locationId = r.text('locationId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const custodianUserId = r.text('custodianUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const costCenter = r.text('costCenter', { max: 200 }) ?? ''
  const serialNo = r.text('serialNo', { max: 200 }) ?? ''
  const barcode = r.text('barcode', { max: 200 }) ?? ''
  const vendorBillId = r.text('vendorBillId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const warrantyUntil = r.text('warrantyUntil', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    code,
    name,
    classId: classId as string,
    acquisitionDate: acquisitionDate as string,
    ...(inServiceDate !== undefined ? { inServiceDate } : {}),
    acquisitionCost: acquisitionCost as string,
    ...(salvageValue !== undefined ? { salvageValue } : {}),
    ...(usefulLifeMonths !== undefined ? { usefulLifeMonths } : {}),
    ...(method !== undefined ? { method: method as AssetMethod } : {}),
    isPassengerCar,
    ...(prorata !== undefined ? { prorata } : {}),
    ...(locationId !== undefined ? { locationId } : {}),
    ...(custodianUserId !== undefined ? { custodianUserId } : {}),
    costCenter,
    serialNo,
    barcode,
    ...(vendorBillId !== undefined ? { vendorBillId } : {}),
    ...(warrantyUntil !== undefined ? { warrantyUntil } : {}),
    notes,
  }
}

const columnsOf = (input: AssetInput) => ({
    code: input.code,
    name: input.name,
    class_id: input.classId,
    acquisition_date: input.acquisitionDate,
    in_service_date: input.inServiceDate ?? null,
    acquisition_cost: input.acquisitionCost,
    salvage_value: input.salvageValue ?? null,
    useful_life_months: input.usefulLifeMonths ?? null,
    method: input.method ?? null,
    is_passenger_car: input.isPassengerCar ? 1 : 0,
    // Binek otomobilde ilk yıl kıst zorunludur (iş kuralı 3).
    prorata: input.isPassengerCar || input.prorata ? 1 : 0,
    location_id: input.locationId ?? null,
    custodian_user_id: input.custodianUserId ?? null,
    cost_center: input.costCenter ?? '',
    serial_no: input.serialNo ?? '',
    barcode: input.barcode ?? '',
    vendor_bill_id: input.vendorBillId ?? null,
    warranty_until: input.warrantyUntil ?? null,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends AssetInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<AssetRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Etiket sayımda kıymeti tek başına tanıtır; iki kartta aynı olamaz. */
async function assertBarcode(table: ScopedTable<AssetRow>, value: string | undefined, selfId?: string) {
  const clash = value ? await table.findOne({ barcode: value }) : undefined
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'barcode', message: __('bu etiket {code} kartında', { code: clash.code }) }])
}

/** Sınıf kaydından okunan değerler */
export interface ClassIdValues {
  readonly label: string
  readonly defaultLifeMonths: number
  readonly defaultMethod: string
}
/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/asset-refs.ts). */
export interface AssetRefs {
  classId(id: string): Promise<unknown>
  locationId(id: string): Promise<unknown>
  custodianUserId(id: string): Promise<unknown>
  vendorBillId(id: string): Promise<unknown>
  classIdValues(id: string): Promise<ClassIdValues | undefined>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: AssetRefs, input: AssetInput, before?: AssetRow) {
  const links = [
    { path: 'classId', value: input.classId, old: before?.class_id, find: refs.classId },
    { path: 'locationId', value: input.locationId, old: before?.location_id, find: refs.locationId },
    { path: 'custodianUserId', value: input.custodianUserId, old: before?.custodian_user_id, find: refs.custodianUserId },
    { path: 'vendorBillId', value: input.vendorBillId, old: before?.vendor_bill_id, find: refs.vendorBillId },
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

/**
 * Bağlı kayda göre değerler ve zorunluluklar. Bağlantı değişince boş ya da elle değiştirilmemiş alan bağlı
 * kayıttan dolar; bağlı kaydın istediği alanlar boşsa kayıt reddedilir.
 */
async function applyLinks<T extends Pick<AssetInput, 'classId' | 'usefulLifeMonths' | 'method'>>(refs: AssetRefs, input: T, before?: AssetRow): Promise<T> {
  let out = input
  const issues: Array<{ path: string; message: string }> = []
  const missing: string[] = []
  if (out.classId) {
    const source = await refs.classIdValues(out.classId)
    if (source && out.classId !== before?.class_id) {
      if (out.usefulLifeMonths === undefined || out.usefulLifeMonths === before?.useful_life_months) out = { ...out, usefulLifeMonths: source.defaultLifeMonths }
    }
    // Boşaltılan ömür ve yöntem de sınıftan gelir (builder copyFrom'u seçim listesinde üretmez).
    if (source && out.usefulLifeMonths === undefined) out = { ...out, usefulLifeMonths: source.defaultLifeMonths }
    if (source && !out.method) out = { ...out, method: source.defaultMethod as AssetMethod }
    if (issues.length) throw new ValidationError(__('"{label}" için önce şu alanları doldurun: {missing}.', { label: source?.label, missing: missing.join(', ') }), issues)
  }
  return out
}

/** Geçmişte görünen alan farkı */
export const assetChanges = (before: AssetRow, after: AssetRow) =>
  auditDiff({ ...toAsset(before) }, { ...toAsset(after) }, ['code', 'name', 'classId', 'acquisitionDate', 'inServiceDate', 'acquisitionCost', 'salvageValue', 'costAdjustment', 'accumulatedAdjustment', 'usefulLifeMonths', 'method', 'isPassengerCar', 'prorata', 'locationId', 'custodianUserId', 'costCenter', 'serialNo', 'barcode', 'vendorBillId', 'warrantyUntil', 'notes', 'status'])

const statusLabel = (id: string) => AssetMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: AssetRow) {
  if (!(AssetMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: AssetRow) {
  if (row.status !== AssetMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(AssetMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof AssetMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof AssetRow, string]>>> = translated({
  'commission': [['in_service_date', 'Kullanıma alma tarihi']],
})
/** Düğme için doldurulması gereken alanların adları */
export const missingAssetFields = (row: AssetRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: AssetRow, id: keyof typeof REQUIRED) {
  const missing = missingAssetFields(row, id)
  if (missing.length) throw new ValidationError(__('Önce şu alanları doldurup kaydedin: {missing}.', { missing: missing.join(', ') }), [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: ScheduleTables,
  command: CommandHandlerRegistration<{ id: string; version: number }, AssetDto>['command'],
  id: (typeof AssetMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, AssetDto> {
  const table = t.assets
  const step = AssetMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `assets.asset.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      assertFilled(before, id)
      assertInServiceRules(before)
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: AssetRow = { ...before, ...patch, version }
      await replan(t, ctx, after)
      ctx.audit.resource(RESOURCE, after.id, assetChanges(before, after))
      await signalAsset(ctx, id, toAsset(after), toAsset(before))
      return toAsset(after)
    },
  }
}

export function assetQueryHandlers(table: ScopedTable<AssetRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, AssetDto[]> = {
    query: ListAssets,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toAsset)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<AssetDto>> = {
    query: PageAssets,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: ['draft', 'in_service', 'fully_depreciated'] } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', classId: 'class_id' }
      )
      return { ...found, rows: found.rows.map(toAsset) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, AssetDto> = {
    query: GetAsset,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
      return toAsset(row)
    },
  }
  const search: QueryHandlerRegistration<AssetFilter, AssetDto[]> = {
    query: FindAssets,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const classId = r.text('classId', { pattern: ID }) || undefined
      const status = r.text('status', { pattern: /^(draft|in_service|fully_depreciated|disposed)$/ }) || undefined
      const text = r.text('text', { max: 100 }) || undefined
      r.done()
      return { ...(classId ? { classId } : {}), ...(status ? { status: status as AssetStatus } : {}), ...(text ? { text } : {}) }
    },
    async handle({ classId, status, text }) {
      const rows = await table.find({ ...(classId ? { class_id: classId } : {}), ...(status ? { status } : {}) }, { orderBy: [['code', 'asc']] })
      const lower = (v: string) => v.toLocaleLowerCase('tr-TR')
      return rows.filter((a) => !text || [a.code, a.name, a.serial_no].some((v) => lower(v).includes(lower(text)))).map(toAsset)
    },
  }
  return [list, page, get, search]
}

export function assetCommandHandlers(t: ScheduleTables, refs: AssetRefs) {
  const table = t.assets
  const create: CommandHandlerRegistration<AssetInput, AssetDto> = {
    command: CreateAsset,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readAssetInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const linked = await applyLinks(refs, given)
      const input = { ...linked, prorata: linked.prorata ?? (await loadSettings(t.settings)).prorataAll }
      await assertUnique(table, input.code)
      await assertBarcode(table, input.barcode)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: AssetRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        cost_adjustment: '0',
        accumulated_adjustment: '0',
        status: AssetMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      assertAssetRules(row, undefined, false)
      await table.insert(row)
      await replan(t, ctx, row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalAsset(ctx, 'create', toAsset(row))
      return toAsset(row)
    },
  }

  const update: CommandHandlerRegistration<AssetInput & { id: string; version: number }, AssetDto> = {
    command: UpdateAsset,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readAssetInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
      assertEditable(before)
      const linked = await applyLinks(refs, given, before)
      const input = { ...linked, prorata: linked.prorata ?? before.prorata === 1 }
      await assertBarcode(table, input.barcode, before.id)
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      assertAssetRules({ ...before, ...patch }, before, (await postedLines(t.depreciationLines, before.id)).length > 0)
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: AssetRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, assetChanges(before, after))
      await replan(t, ctx, after)
      await signalAsset(ctx, 'update', toAsset(after), toAsset(before))
      return toAsset(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteAsset,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
      assertDeletable(row)
      try {
        await t.depreciationLines.delete({ asset_id: row.id })
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(t, CommissionAsset, 'commission')]
}
