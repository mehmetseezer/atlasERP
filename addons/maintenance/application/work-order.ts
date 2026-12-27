/**
 * Bakım iş emirleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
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
} from '@atlas/sdk'
import {
  CreateWorkOrder,
  DeleteWorkOrder,
  GetWorkOrder,
  ListWorkOrders,
  PageWorkOrders,
  UpdateWorkOrder,
  ScheduleWorkOrder,
  StartWorkOrder,
  WaitWorkOrder,
  ResumeWorkOrder,
  CompleteWorkOrder,
  VerifyWorkOrder,
  CancelWorkOrder,
  WorkOrderMachine,
  type WorkOrderType,
  type WorkOrderPriority,
  type WorkOrderDto,
  type WorkOrderInput,
} from '../contracts/index.ts'
import { READ_ALL_ORDERS, visibleWorkOrder, workOrderScope } from './access.ts'
import { assertInUse } from './equipment-status.ts'
import type { MaintenanceDeps } from './deps.ts'
import type { MaintenanceTables } from './tables.ts'
import { applyStep } from './work-order-flow.ts'
import { copyChecklist, openWorkOrder } from './work-order-open.ts'
import { RESOURCE, toWorkOrder, workOrderChanges, type WorkOrderRow } from './work-order-row.ts'
import { signalWorkOrder } from './work-order-signals.ts'


const READ = { permission: 'maintenance.work-order.read' } as const
const CREATE = { permission: 'maintenance.work-order.create' } as const
const UPDATE = { permission: 'maintenance.work-order.update' } as const
const DELETE = { permission: 'maintenance.work-order.delete' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readWorkOrderInput(r: InputReader): WorkOrderInput {
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const equipmentId = r.text('equipmentId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const type = r.text('type', { required: true, pattern: /^(preventive|corrective|predictive)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const priority = r.text('priority', { required: true, pattern: /^(low|normal|high|urgent)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const failureCodeId = r.text('failureCodeId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const teamId = r.text('teamId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const technicianId = r.text('technicianId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const plannedStart = r.text('plannedStart', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const plannedEnd = r.text('plannedEnd', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const estimatedMinutes = r.int('estimatedMinutes', { min: 0, max: 100000 })
  const checklistId = r.text('checklistId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const stopsEquipment = r.bool('stopsEquipment') ?? true
  const description = r.text('description', { max: 2000 }) ?? ''
  if (plannedStart && plannedEnd && plannedEnd < plannedStart) r.issues.push({ path: 'plannedEnd', message: __('planlanan başlangıçtan önce olamaz') })
  return {
    subject,
    equipmentId: equipmentId as string,
    type: type as WorkOrderType,
    priority: priority as WorkOrderPriority,
    ...(failureCodeId !== undefined ? { failureCodeId } : {}),
    ...(teamId !== undefined ? { teamId } : {}),
    ...(technicianId !== undefined ? { technicianId } : {}),
    ...(plannedStart !== undefined ? { plannedStart } : {}),
    ...(plannedEnd !== undefined ? { plannedEnd } : {}),
    ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {}),
    ...(checklistId !== undefined ? { checklistId } : {}),
    stopsEquipment,
    description,
  }
}

const columnsOf = (input: WorkOrderInput) => ({
    subject: input.subject,
    equipment_id: input.equipmentId,
    type: input.type,
    priority: input.priority,
    failure_code_id: input.failureCodeId ?? null,
    team_id: input.teamId ?? null,
    technician_id: input.technicianId ?? null,
    planned_start: input.plannedStart ?? null,
    planned_end: input.plannedEnd ?? null,
    estimated_minutes: input.estimatedMinutes ?? null,
    checklist_id: input.checklistId ?? null,
    stops_equipment: input.stopsEquipment ? 1 : 0,
    description: input.description ?? '',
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
  equipmentId(id: string): Promise<unknown>
  failureCodeId(id: string): Promise<unknown>
  teamId(id: string): Promise<unknown>
  technicianId(id: string): Promise<unknown>
  checklistId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: WorkOrderRefs, input: WorkOrderInput, before?: WorkOrderRow, me?: string | null) {
  const links = [
    { path: 'equipmentId', value: input.equipmentId, old: before?.equipment_id, find: refs.equipmentId },
    { path: 'failureCodeId', value: input.failureCodeId, old: before?.failure_code_id, find: refs.failureCodeId },
    { path: 'teamId', value: input.teamId, old: before?.team_id, find: refs.teamId },
    { path: 'technicianId', value: input.technicianId, old: before?.technician_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.technicianId(id)) },
    { path: 'checklistId', value: input.checklistId, old: before?.checklist_id, find: refs.checklistId },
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

/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine alır; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<WorkOrderInput, 'technicianId'>>(ctx: HandlerContext, input: T, before?: WorkOrderRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.technicianId === me || (await ctx.can(READ_ALL_ORDERS))) return input
  if (!input.technicianId) return before && !before.technician_id ? input : { ...input, technicianId: me }
  throw new ValidationError(__('Geçersiz girdi'), [{ path: 'technicianId', message: __('kaydı başkasına vermek için tümünü görme izni gerekir') }])
}

const statusLabel = (id: string) => WorkOrderMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: WorkOrderRow) {
  if (!(WorkOrderMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: WorkOrderRow) {
  if (row.status !== WorkOrderMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(WorkOrderMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof WorkOrderMachine.transitions)[number]['id'], (r: InputReader) => Partial<WorkOrderRow>>> = {
  'complete': (r) => {
    const resolution = r.text('resolution', { max: 2000 }) ?? ''
const rootCause = r.text('rootCause', { max: 200 }) ?? ''
    return {
      ...(r.has('resolution') ? { resolution: resolution } : {}),
      ...(r.has('rootCause') ? { root_cause: rootCause } : {}),
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<WorkOrderRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  deps: MaintenanceDeps,
  command: CommandHandlerRegistration<StepInput, WorkOrderDto>['command'],
  id: (typeof WorkOrderMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, WorkOrderDto> {
  const step = WorkOrderMachine.transitions.find((x) => x.id === id)!
  const { t } = deps
  const table = t.workOrders
  return {
    command: command,
    access: { permission: `maintenance.work-order.${id}` },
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
      if (!before || !(await visibleWorkOrder(ctx, t))(before)) throw new NotFoundError(__('Bakım iş emri bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { ...input.asked, ...(await applyStep(deps, ctx, id, { ...before, ...input.asked })), status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: WorkOrderRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, workOrderChanges(before, after))
      await signalWorkOrder(ctx, id, toWorkOrder(after), toWorkOrder(before))
      return toWorkOrder(after)
    },
  }
}

export function workOrderQueryHandlers(t: MaintenanceTables) {
  const table = t.workOrders
  const list: QueryHandlerRegistration<Record<string, never>, WorkOrderDto[]> = {
    query: ListWorkOrders,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleWorkOrder(ctx, t)).map(toWorkOrder)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<WorkOrderDto>> = {
    query: PageWorkOrders,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await workOrderScope(ctx, t)], views: { mine: [{ technician_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(WorkOrderMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', subject: 'subject', equipmentId: 'equipment_id', failureCodeId: 'failure_code_id' }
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
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleWorkOrder(ctx, t))(row)) throw new NotFoundError(__('Bakım iş emri bulunamadı.'))
      return toWorkOrder(row)
    },
  }
  return [list, page, get]
}

export function workOrderCommandHandlers(deps: MaintenanceDeps, refs: WorkOrderRefs) {
  const { t } = deps
  const table = t.workOrders
  const create: CommandHandlerRegistration<WorkOrderInput, WorkOrderDto> = {
    command: CreateWorkOrder,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readWorkOrderInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await assignOwner(ctx, given)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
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
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleWorkOrder(ctx, t))(before)) throw new NotFoundError(__('Bakım iş emri bulunamadı.'))
      assertEditable(before)
      const input = await assignOwner(ctx, given, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const checklistChanged = (input.checklistId ?? null) !== before.checklist_id
      if (input.equipmentId !== before.equipment_id || input.stopsEquipment !== (before.stops_equipment === 1) || input.type !== before.type) {
        if (before.actual_start) throw new ValidationError(__('Başlamış iş emrinin ekipmanı, türü ve "Ekipman durur" seçimi değiştirilemez.'), [])
        if (before.plan_id && input.equipmentId !== before.equipment_id) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'equipmentId', message: __('plandan açılan iş emrinin ekipmanı değiştirilemez') }])
        await assertInUse(deps, input.equipmentId)
      }
      if (checklistChanged && (await t.workOrderChecks.find({ work_order_id: before.id })).some((c) => c.answer))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'checklistId', message: __('cevap girilmiş kontrol listesi değiştirilemez') }])
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: WorkOrderRow = { ...before, ...patch, version }
      if (checklistChanged) await copyChecklist(deps, ctx, after)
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
      if (!row || !(await visibleWorkOrder(ctx, t))(row)) throw new NotFoundError(__('Bakım iş emri bulunamadı.'))
      assertDeletable(row)
      try {
        await t.workOrderChecks.delete({ work_order_id: row.id })
        await t.workOrderParts.delete({ work_order_id: row.id })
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

  return [create, update, remove, transition(deps, ScheduleWorkOrder, 'schedule'), transition(deps, StartWorkOrder, 'start'), transition(deps, WaitWorkOrder, 'wait'), transition(deps, ResumeWorkOrder, 'resume'), transition(deps, CompleteWorkOrder, 'complete'), transition(deps, VerifyWorkOrder, 'verify'), transition(deps, CancelWorkOrder, 'cancel')]
}
