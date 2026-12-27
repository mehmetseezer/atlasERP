/**
 * Yakıt kayıtları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  matchesAny,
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
  CreateFuelLog,
  DeleteFuelLog,
  GetFuelLog,
  ListFuelLogs,
  PageFuelLogs,
  UpdateFuelLog,
  type FuelLogDto,
  type FuelLogInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type FuelLogRow = {
  id: string
  company_id: string
  number: string
  vehicle_id: string
  driver_id: string | null
  driver_user_id: string | null
  fueled_on: string
  liters: string
  amount: string
  odometer: number | null
  full_tank: number
  station: string
  vendor_id: string
  card_no: string
  receipt_no: string
  consumption: string | null
  bill_id: string
  note: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.fuel-log.read' } as const
const CREATE = { permission: 'fleet.fuel-log.create' } as const
const UPDATE = { permission: 'fleet.fuel-log.update' } as const
const DELETE = { permission: 'fleet.fuel-log.delete' } as const
const RESOURCE = 'fleet.fuel-log'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const FuelLogSequence = translated({
  code: RESOURCE,
  pattern: 'YK-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Yakıt kaydı',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toFuelLog(r: FuelLogRow): FuelLogDto {
  return {
    id: r.id,
    number: r.number,
    vehicleId: r.vehicle_id,
    driverId: r.driver_id,
    driverUserId: r.driver_user_id,
    fueledOn: r.fueled_on,
    liters: r.liters,
    amount: r.amount,
    odometer: r.odometer,
    fullTank: r.full_tank === 1,
    station: r.station,
    vendorId: r.vendor_id,
    cardNo: r.card_no,
    receiptNo: r.receipt_no,
    consumption: r.consumption,
    billId: r.bill_id,
    note: r.note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readFuelLogInput(r: InputReader): FuelLogInput {
  const vehicleId = r.text('vehicleId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const fueledOn = r.text('fueledOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const liters = r.text('liters', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('liters', liters, { min: '0.001' })
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const odometer = r.int('odometer', { min: 0 })
  const fullTank = r.bool('fullTank') ?? true
  const station = r.text('station', { max: 200 }) ?? ''
  const vendorId = r.text('vendorId', { max: 200 }) ?? ''
  const cardNo = r.text('cardNo', { max: 200 }) ?? ''
  const receiptNo = r.text('receiptNo', { max: 200 }) ?? ''
  const note = r.text('note', { max: 200 }) ?? ''
  return {
    vehicleId: vehicleId as string,
    fueledOn: fueledOn as string,
    liters: liters as string,
    amount: amount as string,
    ...(odometer !== undefined ? { odometer } : {}),
    fullTank,
    station,
    vendorId,
    cardNo,
    receiptNo,
    note,
  }
}

const columnsOf = (input: FuelLogInput) => ({
    vehicle_id: input.vehicleId,
    fueled_on: input.fueledOn,
    liters: input.liters,
    amount: input.amount,
    odometer: input.odometer ?? null,
    full_tank: input.fullTank ? 1 : 0,
    station: input.station ?? '',
    vendor_id: input.vendorId ?? '',
    card_no: input.cardNo ?? '',
    receipt_no: input.receiptNo ?? '',
    note: input.note ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/fuel-log-refs.ts). */
export interface FuelLogRefs {
  vehicleId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: FuelLogRefs, input: FuelLogInput, before?: FuelLogRow) {
  const links = [
    { path: 'vehicleId', value: input.vehicleId, old: before?.vehicle_id, find: refs.vehicleId },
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

const READ_ALL = 'fleet.fuel-log.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": fleet.fuel-log.read-all izni olmayan kullanıcı yalnızca kendisinin kayıtları
 * görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function fuelLogScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<FuelLogRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ driver_user_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleFuelLog(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<FuelLogRow, 'driver_user_id'>) => boolean> {
  const scope = await fuelLogScope(ctx)
  return (row) => matchesAny<FuelLogRow>(scope, row)
}

export function fuelLogQueryHandlers(table: ScopedTable<FuelLogRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, FuelLogDto[]> = {
    query: ListFuelLogs,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['fueled_on', 'desc'], ['created_at', 'desc']] })).filter(await visibleFuelLog(ctx)).map(toFuelLog)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<FuelLogDto>> = {
    query: PageFuelLogs,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await fuelLogScope(ctx)], views: { mine: [{ driver_user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['fueled_on', 'desc'], ['created_at', 'desc']] },
        grid,
        { number: 'number', vehicleId: 'vehicle_id', driverId: 'driver_id', driverUserId: 'driver_user_id' }
      )
      return { ...found, rows: found.rows.map(toFuelLog) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, FuelLogDto> = {
    query: GetFuelLog,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleFuelLog(ctx))(row)) throw new NotFoundError(__('Yakıt kaydı bulunamadı.'))
      return toFuelLog(row)
    },
  }
  return [list, page, get]
}

/** Yakıt kaydını açar; form ve yakıt kartı ekstresi aynı kurallardan geçer. */
export async function openFuelLog(table: ScopedTable<FuelLogRow>, refs: FuelLogRefs, rules: RecordRules<FuelLogInput, FuelLogRow>, input: FuelLogInput, ctx: HandlerContext): Promise<FuelLogDto> {
  await assertRefs(refs, input)
  const derived = await rules.write(input, ctx)
  const now = ctx.now().toISOString()
  const row: FuelLogRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(FuelLogSequence.code),
    ...columnsOf(input),
    driver_id: null,
    driver_user_id: null,
    consumption: null,
    bill_id: '',
    ...derived,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await table.insert(row)
  Object.assign(row, await rules.saved?.(row, ctx))
  ctx.audit.resource(RESOURCE, row.id)
  return toFuelLog(row)
}

export function fuelLogCommandHandlers(table: ScopedTable<FuelLogRow>, refs: FuelLogRefs, rules: RecordRules<FuelLogInput, FuelLogRow>) {
  const create: CommandHandlerRegistration<FuelLogInput, FuelLogDto> = {
    command: CreateFuelLog,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readFuelLogInput(r)
      r.done()
      return value
    },
    handle: (input, ctx) => openFuelLog(table, refs, rules, input, ctx),
  }

  const update: CommandHandlerRegistration<FuelLogInput & { id: string; version: number }, FuelLogDto> = {
    command: UpdateFuelLog,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readFuelLogInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleFuelLog(ctx))(before)) throw new NotFoundError(__('Yakıt kaydı bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: FuelLogRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, before.id)
      return toFuelLog(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteFuelLog,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleFuelLog(ctx))(row)) throw new NotFoundError(__('Yakıt kaydı bulunamadı.'))
      await rules.remove?.(row, ctx)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await rules.removed?.(row, ctx)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
