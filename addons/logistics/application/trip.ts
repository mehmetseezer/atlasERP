/**
 * Seferler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  brokenRules,
  type RecordRule,
  localDate,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateTrip,
  DeleteTrip,
  GetTrip,
  ListTrips,
  PageTrips,
  UpdateTrip,
  DepartTrip,
  CompleteTrip,
  CancelTrip,
  TripMachine,
  type TripStatus,
  type TripSource,
  type TripDto,
  type TripDetailDto,
  type TripDocumentInput,
  type TripInput,
} from '../contracts/index.ts'
import { tripTotals, tripProblems } from '../domain/trip.ts'
import { assertPaidBy,
  findTripLines,
  readTripLines,
  saveTripLines,
  withTripTotals,
  type TripLineRow,
} from './trip-line.ts'

import { NO_POSITION, positionOf } from './position.ts'
import type { RecordRules } from './rules.ts'

export type TripRow = {
  id: string
  company_id: string
  number: string
  source: string
  vehicle_id: string | null
  driver_id: string | null
  carrier_id: string | null
  purchase_amount: string | null
  carrier_vehicle_id: string | null
  carrier_driver_id: string | null
  departs_on: string
  returns_on: string | null
  manager_id: string
  plate: string
  revenue: string | null
  cost: string | null
  profit: string | null
  departed_on: string | null
  completed_on: string | null
  bill_id: string | null
  bill_no: string
  billed_amount: string | null
  bill_linked: number
  token: string
  position_lat: string | null
  position_lng: string | null
  position_at: string | null
  uetds_no: string
  cancel_reason: string
  notes: string
  status: string
  amount_total: string | null
  carrier_extra: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.trip.read' } as const
const CREATE = { permission: 'logistics.trip.create' } as const
const UPDATE = { permission: 'logistics.trip.update' } as const
const DELETE = { permission: 'logistics.trip.delete' } as const
const RESOURCE = 'logistics.trip'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const TripSequence = translated({
  code: RESOURCE,
  pattern: 'SF-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Sefer',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toTrip(r: TripRow): TripDto {
  return {
    id: r.id,
    number: r.number,
    source: r.source as TripSource,
    vehicleId: r.vehicle_id,
    driverId: r.driver_id,
    carrierId: r.carrier_id,
    purchaseAmount: r.purchase_amount,
    carrierVehicleId: r.carrier_vehicle_id,
    carrierDriverId: r.carrier_driver_id,
    departsOn: r.departs_on,
    returnsOn: r.returns_on,
    managerId: r.manager_id,
    plate: r.plate,
    revenue: r.revenue,
    cost: r.cost,
    profit: r.profit,
    departedOn: r.departed_on,
    completedOn: r.completed_on,
    billId: r.bill_id,
    billNo: r.bill_no,
    billedAmount: r.billed_amount,
    billLinked: r.bill_linked === 1,
    token: r.token,
    position: positionOf(r),
    uetdsNo: r.uetds_no,
    cancelReason: r.cancel_reason,
    notes: r.notes,
    status: r.status as TripStatus,
    amountTotal: r.amount_total ?? '0',
    carrierExtra: r.carrier_extra,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTripInput(r: InputReader): TripInput {
  const source = r.text('source', { required: true, pattern: /^(own|carrier)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const vehicleId = r.text('vehicleId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const driverId = r.text('driverId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const carrierId = r.text('carrierId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const purchaseAmount = r.text('purchaseAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('purchaseAmount', purchaseAmount, { min: '0' })
  const carrierVehicleId = r.text('carrierVehicleId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const carrierDriverId = r.text('carrierDriverId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const departsOn = r.text('departsOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const returnsOn = r.text('returnsOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const managerId = r.text('managerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    vehicleId: ['own'].includes(source ?? ''),
    driverId: ['own'].includes(source ?? ''),
    carrierId: ['carrier'].includes(source ?? ''),
    purchaseAmount: ['carrier'].includes(source ?? ''),
    carrierVehicleId: ['carrier'].includes(source ?? ''),
    carrierDriverId: ['carrier'].includes(source ?? ''),
  }
  if (shown.vehicleId && !vehicleId) r.issues.push({ path: 'vehicleId', message: __('zorunlu') })
  if (shown.carrierId && !carrierId) r.issues.push({ path: 'carrierId', message: __('zorunlu') })
  return {
    source: source as TripSource,
    ...(shown.vehicleId && vehicleId !== undefined ? { vehicleId } : {}),
    ...(shown.driverId && driverId !== undefined ? { driverId } : {}),
    ...(shown.carrierId && carrierId !== undefined ? { carrierId } : {}),
    ...(shown.purchaseAmount && purchaseAmount !== undefined ? { purchaseAmount } : {}),
    ...(shown.carrierVehicleId && carrierVehicleId !== undefined ? { carrierVehicleId } : {}),
    ...(shown.carrierDriverId && carrierDriverId !== undefined ? { carrierDriverId } : {}),
    departsOn: departsOn as string,
    ...(returnsOn !== undefined ? { returnsOn } : {}),
    managerId: managerId as string,
    notes,
  }
}

const columnsOf = (input: TripInput) => ({
    source: input.source,
    vehicle_id: input.vehicleId ?? null,
    driver_id: input.driverId ?? null,
    carrier_id: input.carrierId ?? null,
    purchase_amount: input.purchaseAmount ?? null,
    carrier_vehicle_id: input.carrierVehicleId ?? null,
    carrier_driver_id: input.carrierDriverId ?? null,
    departs_on: input.departsOn,
    returns_on: input.returnsOn ?? null,
    manager_id: input.managerId,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/trip-refs.ts). */
export interface TripRefs {
  vehicleId(id: string): Promise<unknown>
  driverId(id: string): Promise<unknown>
  carrierId(id: string): Promise<unknown>
  carrierVehicleId(id: string): Promise<unknown>
  carrierDriverId(id: string): Promise<unknown>
  managerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: TripRefs, input: TripInput, before?: TripRow, me?: string | null) {
  const links = [
    { path: 'vehicleId', value: input.vehicleId, old: before?.vehicle_id, find: refs.vehicleId },
    { path: 'driverId', value: input.driverId, old: before?.driver_id, find: refs.driverId },
    { path: 'carrierId', value: input.carrierId, old: before?.carrier_id, find: refs.carrierId },
    { path: 'carrierVehicleId', value: input.carrierVehicleId, old: before?.carrier_vehicle_id, find: refs.carrierVehicleId },
    { path: 'carrierDriverId', value: input.carrierDriverId, old: before?.carrier_driver_id, find: refs.carrierDriverId },
    { path: 'managerId', value: input.managerId, old: before?.manager_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.managerId(id)) },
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

/** Geçmişte görünen alan farkı */
export const tripChanges = (before: TripRow, after: TripRow) =>
  auditDiff({ ...toTrip(before) }, { ...toTrip(after) }, ['source', 'vehicleId', 'driverId', 'carrierId', 'purchaseAmount', 'carrierVehicleId', 'carrierDriverId', 'departsOn', 'returnsOn', 'managerId', 'plate', 'revenue', 'cost', 'profit', 'departedOn', 'completedOn', 'billId', 'billedAmount', 'cancelReason', 'notes', 'status', 'amountTotal'])

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<TripLineRow>, row: TripRow): Promise<TripDetailDto> {
  const [filled = row] = await withTripTotals(lines, [row])
  return { ...toTrip(filled), lines: await findTripLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/trip.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof tripProblems>[0]) {
  const problems = tripProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

/** Belge toplamları; hesap kuralı domain/trip.ts içindedir. */
const totalColumns = (input: TripDocumentInput) => {
  const totals = tripTotals(input.lines)
  return { amount_total: totals.amountTotal, carrier_extra: totals.carrierExtra }
}

/** Kaydederken denetlenen kontroller; karşılaştırılan değerlerden biri boşsa kontrol atlanır. */
const CHECKS: ReadonlyArray<RecordRule<keyof TripRow>> = translated([
  { column: 'returns_on', path: 'returnsOn', op: 'gte', other: 'departs_on', message: 'Tahmini bitiş Çıkış günü tarihinden önce olamaz.' },
])
function assertChecks(row: TripRow, ctx: HandlerContext) {
  const issues = brokenRules(CHECKS, row, { today: localDate(ctx.now()), skipBlank: true })
  if (issues.length) throw new ValidationError(issues.map((i) => i.message).join(' '), issues)
}

/** Düğmenin durumla birlikte kayda yazdığı değerler */
const SETS: Partial<Record<(typeof TripMachine.transitions)[number]['id'], (ctx: HandlerContext) => Partial<TripRow>>> = {
  'depart': (ctx) => ({ departed_on: localDate(ctx.now()) }),
  'complete': (ctx) => ({ completed_on: localDate(ctx.now()) }),
}

const statusLabel = (id: string) => TripMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: TripRow) {
  if (!(TripMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: TripRow) {
  if (row.status !== TripMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(TripMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof TripMachine.transitions)[number]['id'], (r: InputReader) => Partial<TripRow>>> = {
  'cancel': (r) => {
    const cancelReason = r.text('cancelReason', { required: true, max: 200 }) ?? ''
    return {
      cancel_reason: cancelReason,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<TripRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<TripRow>,
  lines: ScopedTable<TripLineRow>,
  command: CommandHandlerRegistration<StepInput, TripDetailDto>['command'],
  id: (typeof TripMachine.transitions)[number]['id'],
  rules: RecordRules<TripInput, TripRow>
): CommandHandlerRegistration<StepInput, TripDetailDto> {
  const step = TripMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `logistics.trip.${id}` },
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
      if (!before) throw new NotFoundError(__('Sefer bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      if (step.requireLines) assertComplete(await findTripLines(lines, before.id))
      const patch = { ...input.asked, ...SETS[id]?.(ctx), ...(await rules.step?.(id, before, ctx, input.asked ?? {})), status: step.to, updated_at: ctx.now().toISOString() }
      assertChecks({ ...before, ...patch }, ctx)
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: TripRow = { ...before, ...patch, version }
      Object.assign(after, await rules.stepped?.(id, after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, tripChanges(before, after))
      return detail(lines, after)
    },
  }
}

export function tripQueryHandlers(table: ScopedTable<TripRow>, lines: ScopedTable<TripLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TripDto[]> = {
    query: ListTrips,
    access: READ,
    async handle() {
      return (await withTripTotals(lines, await table.find({}, { orderBy: [['departs_on', 'desc']] }))).map(toTrip)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TripDto>> = {
    query: PageTrips,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(TripMachine) } }] }, orderBy: [['departs_on', 'desc']] },
        grid,
        { number: 'number', plate: 'plate', carrierId: 'carrier_id', driverId: 'driver_id' }
      )
      return { ...found, rows: (await withTripTotals(lines, found.rows)).map(toTrip) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TripDetailDto> = {
    query: GetTrip,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Sefer bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

/** Yeni sefer; kayıt formu, araç atama ve kabul edilen teklif buradan açar. */
export async function openTrip(table: ScopedTable<TripRow>, lines: ScopedTable<TripLineRow>, refs: TripRefs, rules: RecordRules<TripInput, TripRow>, input: TripDocumentInput, ctx: HandlerContext): Promise<TripRow> {
  await assertRefs(refs, input, undefined, ctx.principal?.userId)
  const derived = await rules.write?.(input, ctx)
  const now = ctx.now().toISOString()
  const row: TripRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(TripSequence.code),
    ...columnsOf(input),
    plate: '',
    revenue: null,
    cost: null,
    profit: null,
    departed_on: null,
    completed_on: null,
    bill_id: null,
    bill_no: '',
    billed_amount: null,
    bill_linked: 0,
    token: '',
    ...NO_POSITION,
    uetds_no: '',
    cancel_reason: '',
    status: TripMachine.initial,
    ...totalColumns(input),
    ...derived,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  assertChecks(row, ctx)
  await table.insert(row)
  await saveTripLines(lines, ctx, row.id, input.lines)
  Object.assign(row, await rules.saved?.(row, ctx))
  ctx.audit.resource(RESOURCE, row.id)
  return row
}

export function tripCommandHandlers(table: ScopedTable<TripRow>, lines: ScopedTable<TripLineRow>, refs: TripRefs, rules: RecordRules<TripInput, TripRow> = {}) {
  const create: CommandHandlerRegistration<TripDocumentInput, TripDetailDto> = {
    command: CreateTrip,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readTripInput(r), lines: readTripLines(input, r) }
      assertPaidBy(r, value.source, value.lines)
      r.done()
      return value
    },
    handle: async (input, ctx) => detail(lines, await openTrip(table, lines, refs, rules, input, ctx)),
  }

  const update: CommandHandlerRegistration<TripDocumentInput & { id: string; version: number }, TripDetailDto> = {
    command: UpdateTrip,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readTripInput(r), lines: readTripLines(input, r) }
      assertPaidBy(r, value.source, value.lines)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Sefer bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), ...(await rules.write?.(input, ctx, before)), ...totalColumns(input), updated_at: ctx.now().toISOString() }
      assertChecks({ ...before, ...patch }, ctx)
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveTripLines(lines, ctx, before.id, input.lines)
      const after: TripRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, tripChanges(before, after))
      return detail(lines, after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTrip,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Sefer bulunamadı.'))
      assertDeletable(row)
      await rules.remove?.(row, ctx)
      try {
        await lines.delete({ trip_id: row.id })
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

  return [create, update, remove, transition(table, lines, DepartTrip, 'depart', rules), transition(table, lines, CompleteTrip, 'complete', rules), transition(table, lines, CancelTrip, 'cancel', rules)]
}
