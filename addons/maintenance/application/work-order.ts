/**
 * Bakım iş emirleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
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
  type WorkOrderStatus,
  type WorkOrderType,
  type WorkOrderPriority,
  type WorkOrderDto,
  type WorkOrderInput,
} from '../contracts/index.ts'
import { signalWorkOrder } from './work-order-signals.ts'

export type WorkOrderRow = {
  id: string
  company_id: string
  number: string
  subject: string
  equipment_id: string
  type: string
  priority: string
  failure_code_id: string | null
  team_id: string | null
  technician_id: string | null
  planned_start: string | null
  planned_end: string | null
  estimated_minutes: number | null
  checklist_id: string | null
  stops_equipment: number
  description: string
  plan_id: string | null
  due_on: string | null
  source_id: string | null
  actual_start: string | null
  actual_end: string | null
  downtime_minutes: number | null
  labor_minutes: number | null
  labor_cost: string | null
  parts_cost: string | null
  root_cause: string
  resolution: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'maintenance.work-order.read' } as const
const CREATE = { permission: 'maintenance.work-order.create' } as const
const UPDATE = { permission: 'maintenance.work-order.update' } as const
const DELETE = { permission: 'maintenance.work-order.delete' } as const
const RESOURCE = 'maintenance.work-order'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const WorkOrderSequence = {
  code: RESOURCE,
  pattern: 'BIE-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Bakım iş emri',
} as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toWorkOrder(r: WorkOrderRow): WorkOrderDto {
  return {
    id: r.id,
    number: r.number,
    subject: r.subject,
    equipmentId: r.equipment_id,
    type: r.type as WorkOrderType,
    priority: r.priority as WorkOrderPriority,
    failureCodeId: r.failure_code_id,
    teamId: r.team_id,
    technicianId: r.technician_id,
    plannedStart: r.planned_start,
    plannedEnd: r.planned_end,
    estimatedMinutes: r.estimated_minutes,
    checklistId: r.checklist_id,
    stopsEquipment: r.stops_equipment === 1,
    description: r.description,
    planId: r.plan_id,
    dueOn: r.due_on,
    sourceId: r.source_id,
    actualStart: r.actual_start,
    actualEnd: r.actual_end,
    downtimeMinutes: r.downtime_minutes,
    laborMinutes: r.labor_minutes,
    laborCost: r.labor_cost,
    partsCost: r.parts_cost,
    rootCause: r.root_cause,
    resolution: r.resolution,
    status: r.status as WorkOrderStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readWorkOrderInput(r: InputReader): WorkOrderInput {
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const equipmentId = r.text('equipmentId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const type = r.text('type', { required: true, pattern: /^(preventive|corrective|predictive)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const priority = r.text('priority', { required: true, pattern: /^(low|normal|high|urgent)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const failureCodeId = r.text('failureCodeId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const teamId = r.text('teamId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const technicianId = r.text('technicianId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const plannedStart = r.text('plannedStart', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const plannedEnd = r.text('plannedEnd', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const estimatedMinutes = r.int('estimatedMinutes', { min: 0, max: 100000 })
  const checklistId = r.text('checklistId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const stopsEquipment = r.bool('stopsEquipment') ?? true
  const description = r.text('description', { max: 2000 }) ?? ''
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
    throw new ValidationError('Geçersiz girdi', [{ path: 'custom', message: 'alan kodu → değer nesnesi olmalı' }])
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
    if (!found) issues.push({ path, message: 'kayıt bulunamadı' })
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
}

const READ_ALL = 'maintenance.work-order.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": maintenance.work-order.read-all izni olmayan kullanıcı yalnızca kendisinin ve
 * sahibi atanmamış kayıtları görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function workOrderScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<WorkOrderRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [{ technician_id: null }, ...(me ? [{ technician_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleWorkOrder(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<WorkOrderRow, 'technician_id'>) => boolean> {
  const scope = await workOrderScope(ctx)
  return (row) => matchesAny<WorkOrderRow>(scope, row)
}

/** Tümünü görme izni olmayan kullanıcı kaydı yalnızca kendine alır; boş bırakırsa yeni kayıt kendisinin olur. */
async function assignOwner<T extends Pick<WorkOrderInput, 'technicianId'>>(ctx: HandlerContext, input: T, before?: WorkOrderRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || input.technicianId === me || (await ctx.can(READ_ALL))) return input
  if (!input.technicianId) return before && !before.technician_id ? input : { ...input, technicianId: me }
  throw new ValidationError('Geçersiz girdi', [{ path: 'technicianId', message: 'kaydı başkasına vermek için tümünü görme izni gerekir' }])
}

/** Geçmişte görünen alan farkı */
export const workOrderChanges = (before: WorkOrderRow, after: WorkOrderRow) =>
  auditDiff({ ...toWorkOrder(before) }, { ...toWorkOrder(after) }, ['subject', 'equipmentId', 'type', 'priority', 'failureCodeId', 'teamId', 'technicianId', 'plannedStart', 'plannedEnd', 'estimatedMinutes', 'checklistId', 'stopsEquipment', 'description', 'planId', 'dueOn', 'sourceId', 'actualStart', 'actualEnd', 'downtimeMinutes', 'laborMinutes', 'laborCost', 'partsCost', 'rootCause', 'resolution', 'status'])

const statusLabel = (id: string) => WorkOrderMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: WorkOrderRow) {
  if (!(WorkOrderMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(`"${statusLabel(row.status)}" durumundaki kayıt değiştirilemez.`, [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: WorkOrderRow) {
  if (row.status !== WorkOrderMachine.initial)
    throw new ValidationError(`Yalnızca "${statusLabel(WorkOrderMachine.initial)}" durumundaki kayıt silinebilir (şu an: ${statusLabel(row.status)}).`, [])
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
  table: ScopedTable<WorkOrderRow>,
  command: CommandHandlerRegistration<StepInput, WorkOrderDto>['command'],
  id: (typeof WorkOrderMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, WorkOrderDto> {
  const step = WorkOrderMachine.transitions.find((t) => t.id === id)!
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
      if (!before || !(await visibleWorkOrder(ctx))(before)) throw new NotFoundError('Bakım iş emri bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      const current = { ...before, ...input.asked }
      const patch = { ...input.asked, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: WorkOrderRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, workOrderChanges(before, after))
      await signalWorkOrder(ctx, id, toWorkOrder(after), toWorkOrder(before))
      return toWorkOrder(after)
    },
  }
}

export function workOrderQueryHandlers(table: ScopedTable<WorkOrderRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, WorkOrderDto[]> = {
    query: ListWorkOrders,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleWorkOrder(ctx)).map(toWorkOrder)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<WorkOrderDto>> = {
    query: PageWorkOrders,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await workOrderScope(ctx)], views: { mine: [{ technician_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(WorkOrderMachine) } }] }, orderBy: [['created_at', 'desc']] },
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
      if (!row || !(await visibleWorkOrder(ctx))(row)) throw new NotFoundError('Bakım iş emri bulunamadı.')
      return toWorkOrder(row)
    },
  }
  return [list, page, get]
}

export function workOrderCommandHandlers(table: ScopedTable<WorkOrderRow>, refs: WorkOrderRefs) {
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
      const now = ctx.now().toISOString()
      const row: WorkOrderRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(WorkOrderSequence.code),
        ...columnsOf(input),
        plan_id: null,
        due_on: null,
        source_id: null,
        actual_start: null,
        actual_end: null,
        downtime_minutes: null,
        labor_minutes: null,
        labor_cost: null,
        parts_cost: null,
        root_cause: '',
        resolution: '',
        status: WorkOrderMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalWorkOrder(ctx, 'create', toWorkOrder(row))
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
      if (!before || !(await visibleWorkOrder(ctx))(before)) throw new NotFoundError('Bakım iş emri bulunamadı.')
      assertEditable(before)
      const input = await assignOwner(ctx, given, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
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
      if (!row || !(await visibleWorkOrder(ctx))(row)) throw new NotFoundError('Bakım iş emri bulunamadı.')
      assertDeletable(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, ScheduleWorkOrder, 'schedule'), transition(table, StartWorkOrder, 'start'), transition(table, WaitWorkOrder, 'wait'), transition(table, ResumeWorkOrder, 'resume'), transition(table, CompleteWorkOrder, 'complete'), transition(table, VerifyWorkOrder, 'verify'), transition(table, CancelWorkOrder, 'cancel')]
}
