/**
 * Bakım planları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  localDate,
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
  CreatePlan,
  DeletePlan,
  GetPlan,
  ListPlans,
  PagePlans,
  UpdatePlan,
  PausePlan,
  ResumePlan,
  PlanMachine,
  type PlanStatus,
  type PlanBasis,
  type PlanIntervalUnit,
  type PlanPriority,
  type PlanDto,
  type PlanDetailDto,
  type PlanDocumentInput,
  type PlanInput,
} from '../contracts/index.ts'
import { addInterval } from '../domain/schedule.ts'
import { format, parse, QTY } from '../domain/decimal.ts'
import { assertInUse } from './equipment-status.ts'
import type { MaintenanceDeps } from './rows.ts'
import {
  findPlanLines,
  readPlanLines,
  savePlanLines,
  type PlanLineRow,
} from './plan-line.ts'

export type PlanRow = {
  id: string
  company_id: string
  name: string
  equipment_id: string
  basis: string
  interval_count: number | null
  interval_unit: string | null
  next_due_on: string | null
  meter_id: string | null
  meter_interval: string | null
  next_due_meter: string | null
  checklist_id: string | null
  team_id: string | null
  technician_id: string | null
  priority: string
  estimated_minutes: number | null
  stops_equipment: number
  last_done_on: string | null
  last_done_meter: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'maintenance.plan.read' } as const
const CREATE = { permission: 'maintenance.plan.create' } as const
const UPDATE = { permission: 'maintenance.plan.update' } as const
const DELETE = { permission: 'maintenance.plan.delete' } as const
const RESOURCE = 'maintenance.plan'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toPlan(r: PlanRow): PlanDto {
  return {
    id: r.id,
    name: r.name,
    equipmentId: r.equipment_id,
    basis: r.basis as PlanBasis,
    intervalCount: r.interval_count,
    intervalUnit: r.interval_unit as PlanIntervalUnit | null,
    nextDueOn: r.next_due_on,
    meterId: r.meter_id,
    meterInterval: r.meter_interval,
    nextDueMeter: r.next_due_meter,
    checklistId: r.checklist_id,
    teamId: r.team_id,
    technicianId: r.technician_id,
    priority: r.priority as PlanPriority,
    estimatedMinutes: r.estimated_minutes,
    stopsEquipment: r.stops_equipment === 1,
    lastDoneOn: r.last_done_on,
    lastDoneMeter: r.last_done_meter,
    notes: r.notes,
    status: r.status as PlanStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readPlanInput(r: InputReader): PlanInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const equipmentId = r.text('equipmentId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const basis = r.text('basis', { required: true, pattern: /^(calendar|meter)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const intervalCount = r.int('intervalCount', { min: 1, max: 1000 })
  const intervalUnit = r.text('intervalUnit', { pattern: /^(day|week|month|year)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const nextDueOn = r.text('nextDueOn', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const meterId = r.text('meterId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const meterInterval = r.text('meterInterval', { max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  r.range('meterInterval', meterInterval, { min: '0.001' })
  const nextDueMeter = r.text('nextDueMeter', { max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  r.range('nextDueMeter', nextDueMeter, { min: '0' })
  const checklistId = r.text('checklistId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const teamId = r.text('teamId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const technicianId = r.text('technicianId', { pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const priority = r.text('priority', { required: true, pattern: /^(low|normal|high|urgent)$/, patternMessage: 'listeden bir değer seçin' }) || undefined
  const estimatedMinutes = r.int('estimatedMinutes', { min: 0, max: 100000 })
  const stopsEquipment = r.bool('stopsEquipment') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    intervalCount: ['calendar'].includes(basis ?? ''),
    intervalUnit: ['calendar'].includes(basis ?? ''),
    nextDueOn: ['calendar'].includes(basis ?? ''),
    meterId: ['meter'].includes(basis ?? ''),
    meterInterval: ['meter'].includes(basis ?? ''),
    nextDueMeter: ['meter'].includes(basis ?? ''),
  }
  if (shown.intervalCount && intervalCount === undefined) r.issues.push({ path: 'intervalCount', message: 'zorunlu' })
  if (shown.intervalUnit && !intervalUnit) r.issues.push({ path: 'intervalUnit', message: 'zorunlu' })
  if (shown.meterId && !meterId) r.issues.push({ path: 'meterId', message: 'zorunlu' })
  if (shown.meterInterval && !meterInterval) r.issues.push({ path: 'meterInterval', message: 'zorunlu' })
  return {
    name,
    equipmentId: equipmentId as string,
    basis: basis as PlanBasis,
    ...(shown.intervalCount && intervalCount !== undefined ? { intervalCount } : {}),
    ...(shown.intervalUnit && intervalUnit !== undefined ? { intervalUnit: intervalUnit as PlanIntervalUnit } : {}),
    ...(shown.nextDueOn && nextDueOn !== undefined ? { nextDueOn } : {}),
    ...(shown.meterId && meterId !== undefined ? { meterId } : {}),
    ...(shown.meterInterval && meterInterval !== undefined ? { meterInterval } : {}),
    ...(shown.nextDueMeter && nextDueMeter !== undefined ? { nextDueMeter } : {}),
    ...(checklistId !== undefined ? { checklistId } : {}),
    ...(teamId !== undefined ? { teamId } : {}),
    ...(technicianId !== undefined ? { technicianId } : {}),
    priority: priority as PlanPriority,
    ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {}),
    stopsEquipment,
    notes,
  }
}

const columnsOf = (input: PlanInput) => ({
    name: input.name,
    equipment_id: input.equipmentId,
    basis: input.basis,
    interval_count: input.intervalCount ?? null,
    interval_unit: input.intervalUnit ?? null,
    next_due_on: input.nextDueOn ?? null,
    meter_id: input.meterId ?? null,
    meter_interval: input.meterInterval ?? null,
    next_due_meter: input.nextDueMeter ?? null,
    checklist_id: input.checklistId ?? null,
    team_id: input.teamId ?? null,
    technician_id: input.technicianId ?? null,
    priority: input.priority,
    estimated_minutes: input.estimatedMinutes ?? null,
    stops_equipment: input.stopsEquipment ? 1 : 0,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/plan-refs.ts). */
export interface PlanRefs {
  equipmentId(id: string): Promise<unknown>
  meterId(id: string): Promise<unknown>
  checklistId(id: string): Promise<unknown>
  teamId(id: string): Promise<unknown>
  technicianId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: PlanRefs, input: PlanInput, before?: PlanRow) {
  const links = [
    { path: 'equipmentId', value: input.equipmentId, old: before?.equipment_id, find: refs.equipmentId },
    { path: 'meterId', value: input.meterId, old: before?.meter_id, find: refs.meterId },
    { path: 'checklistId', value: input.checklistId, old: before?.checklist_id, find: refs.checklistId },
    { path: 'teamId', value: input.teamId, old: before?.team_id, find: refs.teamId },
    { path: 'technicianId', value: input.technicianId, old: before?.technician_id, find: refs.technicianId },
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

/** Geçmişte görünen alan farkı */
export const planChanges = (before: PlanRow, after: PlanRow) =>
  auditDiff({ ...toPlan(before) }, { ...toPlan(after) }, ['name', 'equipmentId', 'basis', 'intervalCount', 'intervalUnit', 'nextDueOn', 'meterId', 'meterInterval', 'nextDueMeter', 'checklistId', 'teamId', 'technicianId', 'priority', 'estimatedMinutes', 'stopsEquipment', 'lastDoneOn', 'lastDoneMeter', 'notes', 'status'])

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<PlanLineRow>, row: PlanRow): Promise<PlanDetailDto> {
  return { ...toPlan(row), lines: await findPlanLines(lines, row.id) }
}

/**
 * Planın hedefi ve parçaları: sayaç planın ekipmanına ait olmalı; ilk hedef verilmezse bugünden (sayaçta bugünkü
 * toplamdan) bir aralık sonradır. Stok parçasının adı kataloğdan yazılır.
 */
async function complete(deps: MaintenanceDeps, ctx: HandlerContext, input: PlanDocumentInput, before?: PlanRow): Promise<PlanDocumentInput> {
  if (input.equipmentId !== before?.equipment_id) await assertInUse(deps, input.equipmentId)
  const names = input.lines.some((l) => l.variantId) ? new Map((await deps.s.stock()?.products())?.map((p) => [p.value, p.label])) : new Map<string, string>()
  const issues: Array<{ path: string; message: string }> = []
  const lines = input.lines.map((line, i) => {
    if (!line.variantId && !line.partName) issues.push({ path: `lines.${i}.partName`, message: 'stok ürünü seçin ya da parçanın adını yazın' })
    return line.variantId && !line.partName ? { ...line, partName: (names.get(line.variantId) ?? 'Stok ürünü').slice(0, 200) } : line
  })
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
  if (input.basis === 'calendar') return { ...input, lines, nextDueOn: input.nextDueOn ?? addInterval(localDate(ctx.now()), input.intervalCount!, input.intervalUnit!) }
  const meter = await deps.t.meters.findOne({ id: input.meterId! })
  if (meter?.equipment_id !== input.equipmentId) throw new ValidationError('Geçersiz girdi', [{ path: 'meterId', message: 'sayaç bu ekipmana ait değil' }])
  return { ...input, lines, nextDueMeter: input.nextDueMeter ?? format(parse(meter.total_value ?? '0', QTY) + parse(input.meterInterval!, QTY), QTY) }
}

const statusLabel = (id: string) => PlanMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: PlanRow) {
  if (!(PlanMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(`"${statusLabel(row.status)}" durumundaki kayıt değiştirilemez.`, [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: PlanRow) {
  if (row.status !== PlanMachine.initial)
    throw new ValidationError(`Yalnızca "${statusLabel(PlanMachine.initial)}" durumundaki kayıt silinebilir (şu an: ${statusLabel(row.status)}).`, [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<PlanRow>,
  lines: ScopedTable<PlanLineRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, PlanDetailDto>['command'],
  id: (typeof PlanMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, PlanDetailDto> {
  const step = PlanMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `maintenance.plan.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError('Bakım planı bulunamadı.')
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(`"${step.label}" bu durumda yapılamaz (şu an: ${statusLabel(before.status)}).`, [])
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: PlanRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, planChanges(before, after))
      return detail(lines, after)
    },
  }
}

export function planQueryHandlers(table: ScopedTable<PlanRow>, lines: ScopedTable<PlanLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, PlanDto[]> = {
    query: ListPlans,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toPlan)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<PlanDto>> = {
    query: PagePlans,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(PlanMachine) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', equipmentId: 'equipment_id' }
      )
      return { ...found, rows: found.rows.map(toPlan) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, PlanDetailDto> = {
    query: GetPlan,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError('Bakım planı bulunamadı.')
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function planCommandHandlers(deps: MaintenanceDeps, refs: PlanRefs) {
  const [table, lines] = [deps.t.plans, deps.t.planLines]
  const create: CommandHandlerRegistration<PlanDocumentInput, PlanDetailDto> = {
    command: CreatePlan,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readPlanInput(r), lines: readPlanLines(input, r) }
      r.done()
      return value
    },
    async handle(given, ctx) {
      await assertRefs(refs, given)
      const input = await complete(deps, ctx, given)
      const now = ctx.now().toISOString()
      const row: PlanRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        last_done_on: null,
        last_done_meter: null,
        status: PlanMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await savePlanLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<PlanDocumentInput & { id: string; version: number }, PlanDetailDto> = {
    command: UpdatePlan,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readPlanInput(r), lines: readPlanLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before) throw new NotFoundError('Bakım planı bulunamadı.')
      assertEditable(before)
      await assertRefs(refs, given, before)
      const input = await complete(deps, ctx, given, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, given.version, patch)
      await savePlanLines(lines, ctx, before.id, input.lines)
      const after: PlanRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, planChanges(before, after))
      return detail(lines, after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeletePlan,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Bakım planı bulunamadı.')
      assertDeletable(row)
      try {
        await lines.delete({ plan_id: row.id })
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, lines, PausePlan, 'pause'), transition(table, lines, ResumePlan, 'resume')]
}
