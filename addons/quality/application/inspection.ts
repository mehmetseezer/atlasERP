/**
 * Muayeneler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateInspection,
  DeleteInspection,
  GetInspection,
  ListInspections,
  PageInspections,
  UpdateInspection,
  StartInspection,
  AcceptInspection,
  DeviateInspection,
  RejectInspection,
  CancelInspection,
  InspectionMachine,
  type InspectionStatus,
  type InspectionTrigger,
  type InspectionDto,
  type InspectionInput,
} from '../contracts/index.ts'
import { signalInspection } from './inspection-signals.ts'
import type { QualityDeps } from './deps.ts'
import { applyInspectionStep, holdInspectionHandler } from './inspection-flow.ts'
import { clearSheet, copyCharacteristics, hasResults, planSample } from './inspection-sheet.ts'
import type { InspectionRow, PlanRow } from './rows.ts'
import { publishSupplierScore } from './supplier-scores.ts'

const READ = { permission: 'quality.inspection.read' } as const
const CREATE = { permission: 'quality.inspection.create' } as const
const UPDATE = { permission: 'quality.inspection.update' } as const
const DELETE = { permission: 'quality.inspection.delete' } as const
const RESOURCE = 'quality.inspection'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const InspectionSequence = translated({
  code: RESOURCE,
  pattern: 'MUA-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Muayene',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toInspection(r: InspectionRow): InspectionDto {
  return {
    id: r.id,
    number: r.number,
    planId: r.plan_id,
    variantId: r.variant_id,
    lotNo: r.lot_no,
    qtyReceived: r.qty_received,
    supplierId: r.supplier_id,
    warehouseId: r.warehouse_id,
    inspectorId: r.inspector_id,
    notes: r.notes,
    trigger: r.trigger as InspectionTrigger | null,
    sourceType: r.source_type,
    sourceId: r.source_id,
    sourceNo: r.source_no,
    blocksShipment: r.blocks_shipment === 1,
    held: r.held === 1,
    serials: r.serials,
    sampleSize: r.sample_size,
    acceptNumber: r.accept_number,
    qtyAccepted: r.qty_accepted,
    qtyRejected: r.qty_rejected,
    rejectedSerials: r.rejected_serials,
    decidedOn: r.decided_on,
    decisionNote: r.decision_note,
    status: r.status as InspectionStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readInspectionInput(r: InputReader): InspectionInput {
  const planId = r.text('planId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const variantId = r.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const lotNo = r.text('lotNo', { max: 200 }) ?? ''
  const qtyReceived = r.text('qtyReceived', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('qtyReceived', qtyReceived, { min: '0.001' })
  const supplierId = r.text('supplierId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const warehouseId = r.text('warehouseId', { max: 200 }) ?? ''
  const inspectorId = r.text('inspectorId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    planId: planId as string,
    variantId: variantId as string,
    lotNo,
    qtyReceived: qtyReceived as string,
    ...(supplierId !== undefined ? { supplierId } : {}),
    warehouseId,
    ...(inspectorId !== undefined ? { inspectorId } : {}),
    notes,
  }
}

const columnsOf = (input: InspectionInput) => ({
    plan_id: input.planId,
    variant_id: input.variantId,
    lot_no: input.lotNo ?? '',
    qty_received: input.qtyReceived,
    supplier_id: input.supplierId ?? null,
    warehouse_id: input.warehouseId ?? '',
    inspector_id: input.inspectorId ?? null,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends InspectionInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/inspection-refs.ts). */
export interface InspectionRefs {
  planId(id: string): Promise<unknown>
  variantId(id: string): Promise<unknown>
  supplierId(id: string): Promise<unknown>
  inspectorId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: InspectionRefs, input: InspectionInput, before?: InspectionRow) {
  const links = [
    { path: 'planId', value: input.planId, old: before?.plan_id, find: refs.planId },
    { path: 'variantId', value: input.variantId, old: before?.variant_id, find: refs.variantId },
    { path: 'supplierId', value: input.supplierId, old: before?.supplier_id, find: refs.supplierId },
    { path: 'inspectorId', value: input.inspectorId, old: before?.inspector_id, find: refs.inspectorId },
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
export const inspectionChanges = (before: InspectionRow, after: InspectionRow) =>
  auditDiff({ ...toInspection(before) }, { ...toInspection(after) }, ['planId', 'variantId', 'lotNo', 'qtyReceived', 'supplierId', 'warehouseId', 'inspectorId', 'notes', 'trigger', 'sourceType', 'sourceId', 'sourceNo', 'blocksShipment', 'held', 'serials', 'sampleSize', 'acceptNumber', 'qtyAccepted', 'qtyRejected', 'rejectedSerials', 'decidedOn', 'decisionNote', 'status'])

const statusLabel = (id: string) => InspectionMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: InspectionRow) {
  if (!(InspectionMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: InspectionRow) {
  if (row.status !== InspectionMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(InspectionMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof InspectionMachine.transitions)[number]['id'], (r: InputReader) => Partial<InspectionRow>>> = {
  'deviate': (r) => {
    const decisionNote = r.text('decisionNote', { required: true, max: 2000 }) ?? ''
    return {
      decision_note: decisionNote,
    }
  },
  'reject': (r) => {
    const qtyRejected = r.text('qtyRejected', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
    r.range('qtyRejected', qtyRejected, { min: '0.001' })
    const rejectedSerials = r.text('rejectedSerials', { max: 20_000 }) ?? ''
    const decisionNote = r.text('decisionNote', { max: 2000 }) ?? ''
    return {
      qty_rejected: qtyRejected as string,
      ...(r.has('rejectedSerials') ? { rejected_serials: rejectedSerials } : {}),
      ...(r.has('decisionNote') ? { decision_note: decisionNote } : {}),
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<InspectionRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  deps: QualityDeps,
  command: CommandHandlerRegistration<StepInput, InspectionDto>['command'],
  id: (typeof InspectionMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, InspectionDto> {
  const table = deps.t.inspections
  const step = InspectionMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `quality.inspection.${id}` },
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
      if (!before) throw new NotFoundError(__('Muayene bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const effects = await applyInspectionStep(deps, ctx, id, { ...before, ...input.asked })
      const patch = { ...input.asked, ...effects, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: InspectionRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, inspectionChanges(before, after))
      await signalInspection(ctx, id, toInspection(after), toInspection(before))
      await publishSupplierScore(deps, ctx, after)
      return toInspection(after)
    },
  }
}

export function inspectionQueryHandlers(table: ScopedTable<InspectionRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, InspectionDto[]> = {
    query: ListInspections,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toInspection)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<InspectionDto>> = {
    query: PageInspections,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(InspectionMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', planId: 'plan_id', variantId: 'variant_id', lotNo: 'lot_no', supplierId: 'supplier_id' }
      )
      return { ...found, rows: found.rows.map(toInspection) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, InspectionDto> = {
    query: GetInspection,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Muayene bulunamadı.'))
      return toInspection(row)
    },
  }
  return [list, page, get]
}

type NewInspection = Pick<
  InspectionRow,
  | 'plan_id' | 'variant_id' | 'lot_no' | 'qty_received' | 'supplier_id' | 'warehouse_id' | 'inspector_id' | 'notes'
  | 'trigger' | 'source_type' | 'source_id' | 'source_no' | 'blocks_shipment' | 'held' | 'serials'
>

/** Muayeneyi planın özellikleri ve numune sayısıyla açar; elle ve olaydan açılan muayene aynı yoldan geçer. */
export async function insertInspection(deps: QualityDeps, ctx: HandlerContext, plan: PlanRow, values: Omit<NewInspection, 'plan_id'>): Promise<InspectionRow> {
  const sample = await planSample(deps, plan, values.qty_received)
  const now = ctx.now().toISOString()
  const row: InspectionRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(InspectionSequence.code),
    ...values,
    plan_id: plan.id,
    sample_size: sample.sampleSize,
    accept_number: sample.acceptNumber,
    qty_accepted: null,
    qty_rejected: null,
    rejected_serials: '',
    decided_on: null,
    decision_note: '',
    status: InspectionMachine.initial,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.inspections.insert(row)
  await copyCharacteristics(deps, ctx, row.id, plan.id)
  ctx.audit.resource(RESOURCE, row.id)
  await signalInspection(ctx, 'create', toInspection(row))
  return row
}

/** Karantinadaki ya da belgeden açılan muayenenin malı belgeden gelir; ölçüm girildikten sonra plan ve miktar değişmez. */
async function assertSameParty(deps: QualityDeps, before: InspectionRow, next: ReturnType<typeof columnsOf>) {
  const changed = (['plan_id', 'variant_id', 'lot_no', 'qty_received', 'supplier_id', 'warehouse_id'] as const).filter((k) => next[k] !== before[k])
  const paths = { plan_id: 'planId', variant_id: 'variantId', lot_no: 'lotNo', qty_received: 'qtyReceived', supplier_id: 'supplierId', warehouse_id: 'warehouseId' } as const
  if (changed.length && (before.source_type || before.held === 1))
    throw new ValidationError(__('Geçersiz girdi'), changed.map((k) => ({ path: paths[k], message: before.source_type ? __('kaynak belgeden gelir, değiştirilemez') : __('mal karantinadayken değiştirilemez') })))
  const measured = changed.filter((k) => k === 'plan_id' || k === 'qty_received')
  if (measured.length && (await hasResults(deps, before.id)))
    throw new ValidationError(__('Geçersiz girdi'), measured.map((k) => ({ path: paths[k], message: __('ölçüm girildikten sonra değiştirilemez') })))
  return measured.length > 0
}

export function inspectionCommandHandlers(deps: QualityDeps, refs: InspectionRefs) {
  const table = deps.t.inspections
  const create: CommandHandlerRegistration<InspectionInput, InspectionDto> = {
    command: CreateInspection,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readInspectionInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const plan = (await deps.t.plans.findOne({ id: input.planId }))!
      if (plan.active !== 1) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'planId', message: __('plan pasif') }])
      const { plan_id: _plan, ...values } = columnsOf(input)
      const row = await insertInspection(deps, ctx, plan, {
        ...values,
        inspector_id: values.inspector_id ?? plan.inspector_id,
        trigger: 'manual',
        source_type: '',
        source_id: '',
        source_no: '',
        blocks_shipment: 0,
        held: 0,
        serials: '',
      })
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      return toInspection(row)
    },
  }

  const update: CommandHandlerRegistration<InspectionInput & { id: string; version: number }, InspectionDto> = {
    command: UpdateInspection,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readInspectionInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Muayene bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const next = columnsOf(input)
      const resample = await assertSameParty(deps, before, next)
      const plan = resample ? (await deps.t.plans.findOne({ id: next.plan_id }))! : undefined
      if (plan && plan.id !== before.plan_id) await copyCharacteristics(deps, ctx, before.id, plan.id)
      const sample = plan && (await planSample(deps, plan, next.qty_received))
      const patch = { ...next, ...(sample ? { sample_size: sample.sampleSize, accept_number: sample.acceptNumber } : {}), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: InspectionRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, inspectionChanges(before, after))
      await signalInspection(ctx, 'update', toInspection(after), toInspection(before))
      return toInspection(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteInspection,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Muayene bulunamadı.'))
      assertDeletable(row)
      if (row.source_type || row.held === 1) throw new ConflictError(__('Belgeden açılan ya da malı karantinada olan muayene silinemez.'))
      try {
        await clearSheet(deps, row.id)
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

  return [create, update, remove, transition(deps, StartInspection, 'start'), transition(deps, AcceptInspection, 'accept'), transition(deps, DeviateInspection, 'deviate'), transition(deps, RejectInspection, 'reject'), transition(deps, CancelInspection, 'cancel'), holdInspectionHandler(deps, toInspection)]
}
