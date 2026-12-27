/**
 * İş merkezleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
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
  CreateWorkcenter,
  DeleteWorkcenter,
  GetWorkcenter,
  ListWorkcenters,
  PageWorkcenters,
  UpdateWorkcenter,
  DownWorkcenter,
  MaintainWorkcenter,
  UpWorkcenter,
  CloseWorkcenter,
  WorkcenterMachine,
  type WorkcenterStatus,
  type WorkcenterWorkWeek,
  type WorkcenterDto,
  type WorkcenterInput,
} from '../contracts/index.ts'
import type { WorkcenterRow } from './rows.ts'
import type { ProductionDeps } from './ports.ts'
import { OPEN } from './production.ts'
import { trackDowntime } from './oee.ts'
import { signalWorkcenter } from './workcenter-signals.ts'

export type { WorkcenterRow }

const READ = { permission: 'manufacturing.workcenter.read' } as const
const CREATE = { permission: 'manufacturing.workcenter.create' } as const
const UPDATE = { permission: 'manufacturing.workcenter.update' } as const
const DELETE = { permission: 'manufacturing.workcenter.delete' } as const
const RESOURCE = 'manufacturing.workcenter'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toWorkcenter(r: WorkcenterRow): WorkcenterDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    capacityHours: r.capacity_hours,
    efficiency: r.efficiency,
    costPerHour: r.cost_per_hour,
    workWeek: r.work_week as WorkcenterWorkWeek,
    supplierId: r.supplier_id,
    leadDays: r.lead_days,
    downReason: r.down_reason,
    notes: r.notes,
    status: r.status as WorkcenterStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readWorkcenterInput(r: InputReader): WorkcenterInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const capacityHours = r.text('capacityHours', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const efficiency = r.text('efficiency', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const costPerHour = r.text('costPerHour', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  if (Number(capacityHours) < 0 || Number(capacityHours) > 24) r.issues.push({ path: 'capacityHours', message: __('0 ile 24 arasında olmalı') })
  if (Number(efficiency) <= 0) r.issues.push({ path: 'efficiency', message: __('sıfırdan büyük olmalı') })
  if (Number(costPerHour) < 0) r.issues.push({ path: 'costPerHour', message: __('eksi olamaz') })
  const workWeek = r.text('workWeek', { pattern: /^(five|six|seven)$/, patternMessage: __('listeden bir değer seçin') }) || 'five'
  const supplierId = r.text('supplierId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const leadDays = r.int('leadDays', { min: 0, max: 365 })
  const downReason = r.text('downReason', { max: 200 }) ?? ''
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    code,
    name,
    capacityHours: capacityHours as string,
    efficiency: efficiency as string,
    costPerHour: costPerHour as string,
    workWeek: workWeek as WorkcenterWorkWeek,
    ...(supplierId !== undefined ? { supplierId } : {}),
    ...(leadDays !== undefined ? { leadDays } : {}),
    downReason,
    notes,
  }
}

const columnsOf = (input: WorkcenterInput) => ({
    code: input.code,
    name: input.name,
    capacity_hours: input.capacityHours,
    efficiency: input.efficiency,
    cost_per_hour: input.costPerHour,
    work_week: input.workWeek ?? 'five',
    supplier_id: input.supplierId ?? null,
    lead_days: input.leadDays ?? null,
    down_reason: input.downReason ?? '',
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends WorkcenterInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<WorkcenterRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/workcenter-refs.ts). */
export interface WorkcenterRefs {
  supplierId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: WorkcenterRefs, input: WorkcenterInput, before?: WorkcenterRow) {
  const links = [
    { path: 'supplierId', value: input.supplierId, old: before?.supplier_id, find: refs.supplierId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('tedarikçi rolünde bir cari seçin') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Geçmişte görünen alan farkı */
export const workcenterChanges = (before: WorkcenterRow, after: WorkcenterRow) =>
  auditDiff({ ...toWorkcenter(before) }, { ...toWorkcenter(after) }, ['code', 'name', 'capacityHours', 'efficiency', 'costPerHour', 'workWeek', 'supplierId', 'leadDays', 'downReason', 'notes', 'status'])

const statusLabel = (id: string) => WorkcenterMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: WorkcenterRow) {
  if (!(WorkcenterMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: WorkcenterRow) {
  if (row.status !== WorkcenterMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(WorkcenterMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmeden önce dolu olması gereken alanlar: kolon ve ekrandaki adı */
const REQUIRED: Partial<Record<(typeof WorkcenterMachine.transitions)[number]['id'], ReadonlyArray<readonly [keyof WorkcenterRow, string]>>> = translated({
  'down': [['down_reason', 'Arıza nedeni']],
})
/** Düğme için doldurulması gereken alanların adları */
export const missingWorkcenterFields = (row: WorkcenterRow, id: keyof typeof REQUIRED): string[] =>
  (REQUIRED[id] ?? []).filter(([column]) => row[column] === null || row[column] === '').map(([, label]) => label)
function assertFilled(row: WorkcenterRow, id: keyof typeof REQUIRED) {
  const missing = missingWorkcenterFields(row, id)
  if (missing.length) throw new ValidationError(__('Önce şu alanları doldurup kaydedin: {missing}.', { missing: missing.join(', ') }), [])
}

/** İş merkezi arızalanınca orada bekleyen operasyonu olan açık iş emirlerine not düşülür (iş kuralı 7). */
async function warnWorkOrders(deps: ProductionDeps, ctx: HandlerContext, center: WorkcenterRow) {
  const waiting = await deps.t.woOperations.select({ where: { workcenter_id: center.id, status: { not: 'done' } } })
  const ids = [...new Set(waiting.map((o) => o.work_order_id))]
  if (!ids.length) return
  const open = await deps.t.workOrders.select({ where: { id: { in: ids }, status: { in: OPEN } } })
  for (const wo of open) await ctx.activity.note('manufacturing.work-order', wo.id, sourceText('"{name}" iş merkezi arızalı; buradaki operasyonlar gecikebilir.', { name: center.name }))
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  deps: ProductionDeps,
  table: ScopedTable<WorkcenterRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, WorkcenterDto>['command'],
  id: (typeof WorkcenterMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, WorkcenterDto> {
  const step = WorkcenterMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `manufacturing.workcenter.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İş merkezi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      assertFilled(before, id)
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: WorkcenterRow = { ...before, ...patch, version }
      await trackDowntime(deps.t, ctx, after, step.to)
      ctx.audit.resource(RESOURCE, after.id, workcenterChanges(before, after))
      await signalWorkcenter(ctx, id, toWorkcenter(after), toWorkcenter(before))
      if (id === 'down') await warnWorkOrders(deps, ctx, after)
      return toWorkcenter(after)
    },
  }
}

export function workcenterQueryHandlers(table: ScopedTable<WorkcenterRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, WorkcenterDto[]> = {
    query: ListWorkcenters,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toWorkcenter)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<WorkcenterDto>> = {
    query: PageWorkcenters,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(WorkcenterMachine) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', downReason: 'down_reason' }
      )
      return { ...found, rows: found.rows.map(toWorkcenter) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, WorkcenterDto> = {
    query: GetWorkcenter,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('İş merkezi bulunamadı.'))
      return toWorkcenter(row)
    },
  }
  return [list, page, get]
}

export function workcenterCommandHandlers(table: ScopedTable<WorkcenterRow>, refs: WorkcenterRefs, deps: ProductionDeps) {
  const create: CommandHandlerRegistration<WorkcenterInput, WorkcenterDto> = {
    command: CreateWorkcenter,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readWorkcenterInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: WorkcenterRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        status: WorkcenterMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalWorkcenter(ctx, 'create', toWorkcenter(row))
      return toWorkcenter(row)
    },
  }

  const update: CommandHandlerRegistration<WorkcenterInput & { id: string; version: number }, WorkcenterDto> = {
    command: UpdateWorkcenter,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readWorkcenterInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İş merkezi bulunamadı.'))
      assertEditable(before)
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: WorkcenterRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, workcenterChanges(before, after))
      await signalWorkcenter(ctx, 'update', toWorkcenter(after), toWorkcenter(before))
      return toWorkcenter(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteWorkcenter,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('İş merkezi bulunamadı.'))
      assertDeletable(row)
      try {
        await deps.t.downtimes.delete({ workcenter_id: row.id })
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

  return [create, update, remove, transition(deps, table, DownWorkcenter, 'down'), transition(deps, table, MaintainWorkcenter, 'maintain'), transition(deps, table, UpWorkcenter, 'up'), transition(deps, table, CloseWorkcenter, 'close')]
}
