/**
 * İş emirleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConcurrencyError, ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateWorkOrder,
  DeleteWorkOrder,
  GetWorkOrder,
  ListWorkOrders,
  PageWorkOrders,
  UpdateWorkOrder,
  ReleaseWorkOrder,
  StartWorkOrder,
  HoldWorkOrder,
  ResumeWorkOrder,
  CompleteWorkOrder,
  CancelWorkOrder,
  WorkOrderMachine,
  type WorkOrderStatus,
  type WorkOrderSource,
  type WorkOrderDto,
  type WorkOrderInput,
} from '../contracts/index.ts'
import type { WorkOrderRow } from './rows.ts'
import { QTY, isDecimal, parse } from '../domain/decimal.ts'
import type { ProductionDeps } from './ports.ts'
import { cancel, complete, defaultBom, pauseRunning, release, start } from './production.ts'
import { signalWorkOrder, type WorkOrderSignal } from './work-order-signals.ts'

export type { WorkOrderRow }

const READ = { permission: 'manufacturing.work-order.read' } as const
const CREATE = { permission: 'manufacturing.work-order.create' } as const
const UPDATE = { permission: 'manufacturing.work-order.update' } as const
const DELETE = { permission: 'manufacturing.work-order.delete' } as const
const RESOURCE = 'manufacturing.work-order'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const WorkOrderSequence = translated({
  code: RESOURCE,
  pattern: 'IE-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'İş emri',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toWorkOrder(r: WorkOrderRow): WorkOrderDto {
  return {
    id: r.id,
    number: r.number,
    variantId: r.variant_id,
    bomId: r.bom_id,
    routingId: r.routing_id,
    qtyPlanned: r.qty_planned,
    warehouseId: r.warehouse_id,
    plannedStart: r.planned_start,
    plannedEnd: r.planned_end,
    lotNo: r.lot_no,
    source: r.source as WorkOrderSource,
    sourceId: r.source_id,
    sourceLineId: r.source_line_id,
    sourceNo: r.source_no,
    qtyProduced: r.qty_produced,
    qtyScrapped: r.qty_scrapped,
    actualStart: r.actual_start,
    actualEnd: r.actual_end,
    notes: r.notes,
    status: r.status as WorkOrderStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readWorkOrderInput(r: InputReader): WorkOrderInput {
  const variantId = r.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const bomId = r.text('bomId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const routingId = r.text('routingId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const qtyPlanned = r.text('qtyPlanned', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  if (qtyPlanned && (!isDecimal(qtyPlanned, QTY) || parse(qtyPlanned, QTY) <= 0n)) r.issues.push({ path: 'qtyPlanned', message: __('sıfırdan büyük, en çok 3 ondalık') })
  const warehouseId = r.text('warehouseId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const plannedStart = r.text('plannedStart', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const plannedEnd = r.text('plannedEnd', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const lotNo = r.text('lotNo', { max: 200 }) ?? ''
  if (plannedStart && plannedEnd && plannedEnd < plannedStart) r.issues.push({ path: 'plannedEnd', message: __('başlangıçtan önce olamaz') })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    variantId: variantId as string,
    ...(bomId !== undefined ? { bomId } : {}),
    ...(routingId !== undefined ? { routingId } : {}),
    qtyPlanned: qtyPlanned as string,
    warehouseId: warehouseId as string,
    ...(plannedStart !== undefined ? { plannedStart } : {}),
    ...(plannedEnd !== undefined ? { plannedEnd } : {}),
    lotNo,
    notes,
  }
}

const columnsOf = (input: Resolved) => ({
    variant_id: input.variantId,
    bom_id: input.bomId,
    routing_id: input.routingId ?? null,
    qty_planned: input.qtyPlanned,
    warehouse_id: input.warehouseId,
    planned_start: input.plannedStart ?? null,
    planned_end: input.plannedEnd ?? null,
    lot_no: input.lotNo ?? '',
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends WorkOrderInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/work-order-refs.ts). */
export interface WorkOrderRefs {
  variantId(id: string): Promise<unknown>
  bomId(id: string): Promise<unknown>
  routingId(id: string): Promise<unknown>
  warehouseId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: WorkOrderRefs, input: WorkOrderInput, before?: WorkOrderRow) {
  const links = [
    { path: 'variantId', value: input.variantId, old: before?.variant_id, find: refs.variantId },
    { path: 'bomId', value: input.bomId, old: before?.bom_id, find: refs.bomId },
    { path: 'routingId', value: input.routingId, old: before?.routing_id, find: refs.routingId },
    { path: 'warehouseId', value: input.warehouseId, old: before?.warehouse_id, find: refs.warehouseId },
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

type Resolved = WorkOrderInput & { readonly bomId: string }

/** Boş bırakılan reçete ve rotayı tamamlar; seçilen reçete bu ürünün, kullanımda ve normal türde olmalıdır. */
async function resolve(deps: ProductionDeps, ctx: HandlerContext, input: WorkOrderInput, before?: WorkOrderRow): Promise<Resolved> {
  const refuse = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])
  const product = await deps.products.find(input.variantId)
  if (product) {
    const decimals = await deps.products.decimals(product.uomCode)
    if (parse(input.qtyPlanned, QTY) % 10n ** BigInt(Math.max(0, QTY - decimals)) !== 0n)
      throw refuse('qtyPlanned', decimals ? __('ürünün biriminde en çok {decimals} ondalık', { decimals }) : __('ürünün biriminde tam sayı olmalı'))
  }
  if (before && input.bomId === before.bom_id && input.variantId === before.variant_id) return { ...input, bomId: before.bom_id }
  const bom = input.bomId ? await deps.t.boms.findOne({ id: input.bomId }) : await defaultBom(deps, ctx, input.variantId)
  if (!bom) throw refuse('bomId', __('bu ürünün kullanımda olan reçetesi yok'))
  if (bom.variant_id !== input.variantId) throw refuse('bomId', __('bu reçete başka bir ürünün'))
  if (bom.kind !== 'normal') throw refuse('bomId', __('fantom reçeteyle iş emri açılmaz'))
  if (bom.status !== 'active') throw refuse('bomId', __('reçete kullanımda değil'))
  const routingId = input.routingId ?? bom.routing_id
  return { ...input, bomId: bom.id, ...(routingId ? { routingId } : {}) }
}

/** Siparişten açılan iş emrinin bağlandığı satır */
export interface WorkOrderOrigin {
  readonly source: WorkOrderSource
  readonly sourceId: string
  readonly sourceLineId: string
  readonly sourceNo: string
}
const MANUAL: WorkOrderOrigin = { source: 'manual', sourceId: '', sourceLineId: '', sourceNo: '' }

/** Yeni iş emri: ekrandan ve satış siparişinden aynı yoldan açılır. */
export async function openWorkOrder(deps: ProductionDeps, ctx: HandlerContext, given: WorkOrderInput, origin = MANUAL): Promise<WorkOrderRow> {
  const input = await resolve(deps, ctx, given)
  const now = ctx.now().toISOString()
  const row: WorkOrderRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(WorkOrderSequence.code),
    ...columnsOf(input),
    source: origin.source,
    source_id: origin.sourceId,
    source_line_id: origin.sourceLineId,
    source_no: origin.sourceNo,
    qty_produced: null,
    qty_scrapped: null,
    actual_start: null,
    actual_end: null,
    overhead_rate: '0',
    standard_unit_cost: null,
    material_cost: null,
    operation_cost: null,
    overhead_cost: null,
    subcontract_cost: null,
    status: WorkOrderMachine.initial,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.workOrders.insert(row)
  await signalWorkOrder(ctx, 'create', toWorkOrder(row))
  return row
}

/** Kilitli iş emrine yazar: sürümü artırır, geçmişe işler, olayını yayımlar. */
export async function writeWorkOrder(
  deps: ProductionDeps,
  ctx: HandlerContext,
  before: WorkOrderRow,
  version: number,
  change: Partial<WorkOrderRow>,
  signal?: WorkOrderSignal
): Promise<WorkOrderRow> {
  const patch = { ...change, updated_at: ctx.now().toISOString() }
  const next = await deps.t.workOrders.updateVersioned({ id: before.id }, version, patch)
  const after: WorkOrderRow = { ...before, ...patch, version: next }
  ctx.audit.resource(RESOURCE, after.id, workOrderChanges(before, after))
  if (signal) await signalWorkOrder(ctx, signal, toWorkOrder(after), toWorkOrder(before))
  return after
}

/** Geçmişte görünen alan farkı */
export const workOrderChanges = (before: WorkOrderRow, after: WorkOrderRow) =>
  auditDiff({ ...toWorkOrder(before) }, { ...toWorkOrder(after) }, ['variantId', 'bomId', 'routingId', 'qtyPlanned', 'warehouseId', 'plannedStart', 'plannedEnd', 'lotNo', 'source', 'sourceId', 'sourceLineId', 'sourceNo', 'qtyProduced', 'qtyScrapped', 'actualStart', 'actualEnd', 'notes', 'status'])

const statusLabel = (id: string) => WorkOrderMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: WorkOrderRow) {
  if (row.status !== WorkOrderMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(WorkOrderMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
/** Durum düğmesinin iş emrinin malzeme, operasyon ve maliyetine etkisi */
const EFFECTS: Partial<Record<(typeof WorkOrderMachine.transitions)[number]['id'], (deps: ProductionDeps, ctx: HandlerContext, row: WorkOrderRow) => Promise<Partial<WorkOrderRow>>>> = {
  release,
  start,
  hold: pauseRunning,
  complete,
  cancel,
}

/** Kilitli iş emrinin durumunu değiştirir; planlama önerisi (iptal et) de buradan geçer. */
export async function moveWorkOrder(deps: ProductionDeps, ctx: HandlerContext, before: WorkOrderRow, id: (typeof WorkOrderMachine.transitions)[number]['id']): Promise<WorkOrderRow> {
  const step = WorkOrderMachine.transitions.find((t) => t.id === id)!
  if (!(step.from as readonly string[]).includes(before.status))
    throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
  const effect = (await EFFECTS[id]?.(deps, ctx, before)) ?? {}
  return writeWorkOrder(deps, ctx, before, before.version, { ...effect, status: step.to }, id)
}

function transition(
  deps: ProductionDeps,
  command: CommandHandlerRegistration<{ id: string; version: number }, WorkOrderDto>['command'],
  id: (typeof WorkOrderMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, WorkOrderDto> {
  return {
    command: command,
    access: { permission: `manufacturing.work-order.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await deps.t.workOrders.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İş emri bulunamadı.'))
      if (before.version !== input.version) throw new ConcurrencyError(__('İş emri siz çalışırken değişti; sayfayı yenileyin.'))
      return toWorkOrder(await moveWorkOrder(deps, ctx, before, id))
    },
  }
}

export function workOrderQueryHandlers(table: ScopedTable<WorkOrderRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, WorkOrderDto[]> = {
    query: ListWorkOrders,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toWorkOrder)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<WorkOrderDto>> = {
    query: PageWorkOrders,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(WorkOrderMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', variantId: 'variant_id', bomId: 'bom_id', routingId: 'routing_id', warehouseId: 'warehouse_id' }
      )
      return { ...found, rows: found.rows.map(toWorkOrder) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, WorkOrderDto> = {
    query: GetWorkOrder,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('İş emri bulunamadı.'))
      return toWorkOrder(row)
    },
  }
  return [list, page, get]
}

export function workOrderCommandHandlers(table: ScopedTable<WorkOrderRow>, refs: WorkOrderRefs, deps: ProductionDeps) {
  const create: CommandHandlerRegistration<WorkOrderInput, WorkOrderDto> = {
    command: CreateWorkOrder,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readWorkOrderInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const row = await openWorkOrder(deps, ctx, input)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toWorkOrder(row)
    },
  }

  const update: CommandHandlerRegistration<WorkOrderInput & { id: string; version: number }, WorkOrderDto> = {
    command: UpdateWorkOrder,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readWorkOrderInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İş emri bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(await resolve(deps, ctx, input, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      // Başka rotanın adımlarına ait plan geçersizdir.
      if (patch.routing_id !== before.routing_id) await deps.t.opPlans.delete({ work_order_id: before.id })
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: WorkOrderRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, workOrderChanges(before, after))
      await signalWorkOrder(ctx, 'update', toWorkOrder(after), toWorkOrder(before))
      return toWorkOrder(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteWorkOrder,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('İş emri bulunamadı.'))
      assertEditable(row)
      try {
        await deps.t.opPlans.delete({ work_order_id: row.id })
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

  return [create, update, remove, transition(deps, ReleaseWorkOrder, 'release'), transition(deps, StartWorkOrder, 'start'), transition(deps, HoldWorkOrder, 'hold'), transition(deps, ResumeWorkOrder, 'resume'), transition(deps, CompleteWorkOrder, 'complete'), transition(deps, CancelWorkOrder, 'cancel')]
}
