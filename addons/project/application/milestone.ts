/**
 * Kilometre taşları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateMilestone,
  DeleteMilestone,
  GetMilestone,
  ListMilestones,
  PageMilestones,
  UpdateMilestone,
  ReachMilestone,
  ReopenMilestone,
  InvoiceMilestone,
  MilestoneMachine,
  type MilestoneDto,
  type MilestoneInput,
} from '../contracts/index.ts'
import { invoiceItem, type Invoicing } from './billing.ts'
import { openProject } from './item-rules.ts'
import { milestoneChanges, reachMilestone, toMilestone, writeMilestone } from './milestone-steps.ts'
import { isDate } from '../domain/time.ts'
import { projectItemScope, visibleItem } from './access.ts'
import type { ProjectAppTables, MilestoneRow } from './rows.ts'

export { toMilestone } from './milestone-steps.ts'
export type { MilestoneRow } from './rows.ts'

const READ = { permission: 'project.milestone.read' } as const
const CREATE = { permission: 'project.milestone.create' } as const
const UPDATE = { permission: 'project.milestone.update' } as const
const DELETE = { permission: 'project.milestone.delete' } as const
const RESOURCE = 'project.milestone'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readMilestoneInput(r: InputReader): MilestoneInput {
  const projectId = r.text('projectId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const dueDate = r.text('dueDate', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const amount = r.text('amount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const taskId = r.text('taskId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    projectId: projectId as string,
    name,
    ...(dueDate !== undefined ? { dueDate } : {}),
    ...(amount !== undefined ? { amount } : {}),
    ...(taskId !== undefined ? { taskId } : {}),
    notes,
  }
}

const columnsOf = (input: MilestoneInput) => ({
    project_id: input.projectId,
    name: input.name,
    due_date: input.dueDate ?? null,
    amount: input.amount ?? null,
    task_id: input.taskId ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/milestone-refs.ts). */
export interface MilestoneRefs {
  projectId(id: string): Promise<unknown>
  taskId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: MilestoneRefs, input: MilestoneInput, before?: MilestoneRow) {
  const links = [
    { path: 'projectId', value: input.projectId, old: before?.project_id, find: refs.projectId },
    { path: 'taskId', value: input.taskId, old: before?.task_id, find: refs.taskId },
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

/** Açık proje, geçerli tarih ve aynı projeden görev */
async function assertRules(t: ProjectAppTables, ctx: HandlerContext, input: MilestoneInput): Promise<void> {
  const issues: Array<{ path: string; message: string }> = []
  await openProject(t, ctx, input.projectId, issues)
  if (input.dueDate && !isDate(input.dueDate)) issues.push({ path: 'dueDate', message: __('geçerli bir tarih değil') })
  if (input.taskId && (await t.tasks.findOne({ id: input.taskId }))?.project_id !== input.projectId) issues.push({ path: 'taskId', message: __('görev bu projede değil') })
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

const statusLabel = (id: string) => MilestoneMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: MilestoneRow) {
  if (row.status !== MilestoneMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(MilestoneMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: ProjectAppTables,
  invoicing: Invoicing,
  command: CommandHandlerRegistration<{ id: string; version: number }, MilestoneDto>['command'],
  id: (typeof MilestoneMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, MilestoneDto> {
  const step = MilestoneMachine.transitions.find((x) => x.id === id)!
  const table = t.milestones
  return {
    command: command,
    access: { permission: `project.milestone.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleItem(ctx, t))(before)) throw new NotFoundError(__('Kilometre taşı bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      if (id === 'reach') return toMilestone(await reachMilestone(t, ctx, before, input.version))
      const values =
        id === 'invoice'
          ? { invoice_id: await invoiceItem(t, ctx, invoicing, { type: RESOURCE, id: before.id, version: before.version, projectId: before.project_id, description: before.name, amount: before.amount }) }
          : { reached_on: null }
      return toMilestone(await writeMilestone(t, ctx, before, input.version, { status: step.to, ...values }))
    },
  }
}

export function milestoneQueryHandlers(t: ProjectAppTables) {
  const table = t.milestones
  const list: QueryHandlerRegistration<Record<string, never>, MilestoneDto[]> = {
    query: ListMilestones,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['due_date', 'asc'], ['name', 'asc']] })).filter(await visibleItem(ctx, t)).map(toMilestone)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<MilestoneDto>> = {
    query: PageMilestones,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await projectItemScope<MilestoneRow>(ctx, t)], views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(MilestoneMachine) } }] }, orderBy: [['due_date', 'asc'], ['name', 'asc']] },
        grid,
        { projectId: 'project_id', name: 'name', taskId: 'task_id' }
      )
      return { ...found, rows: found.rows.map(toMilestone) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, MilestoneDto> = {
    query: GetMilestone,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Kilometre taşı bulunamadı.'))
      return toMilestone(row)
    },
  }
  return [list, page, get]
}

export function milestoneCommandHandlers(t: ProjectAppTables, refs: MilestoneRefs, invoicing: Invoicing) {
  const table = t.milestones
  const create: CommandHandlerRegistration<MilestoneInput, MilestoneDto> = {
    command: CreateMilestone,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readMilestoneInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertRules(t, ctx, input)
      const now = ctx.now().toISOString()
      const row: MilestoneRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        reached_on: null,
        invoice_id: '',
        status: MilestoneMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toMilestone(row)
    },
  }

  const update: CommandHandlerRegistration<MilestoneInput & { id: string; version: number }, MilestoneDto> = {
    command: UpdateMilestone,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readMilestoneInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleItem(ctx, t))(before)) throw new NotFoundError(__('Kilometre taşı bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      await assertRules(t, ctx, input)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: MilestoneRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, milestoneChanges(before, after))
      return toMilestone(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteMilestone,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Kilometre taşı bulunamadı.'))
      assertEditable(row)
      try {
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

  return [create, update, remove, transition(t, invoicing, ReachMilestone, 'reach'), transition(t, invoicing, ReopenMilestone, 'reopen'), transition(t, invoicing, InvoiceMilestone, 'invoice')]
}
