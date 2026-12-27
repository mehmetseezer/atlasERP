/**
 * Görevler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
} from '@atlas/sdk'
import {
  CreateTask,
  DeleteTask,
  GetTask,
  ListTasks,
  UpdateTask,
  MoveTask,
  PageTasks,
  type TaskPriority,
  type TaskDto,
  type TaskInput,
} from '../contracts/index.ts'
import { signalTask } from './task-signals.ts'
import { visibleTask, taskScope } from './access.ts'
import { assertRules, checkPredecessors, statusesOf, withStatus } from './task-rules.ts'
import { isClosed } from './time.ts'
import type { ProjectAppTables, TaskRow } from './rows.ts'

export type { TaskRow } from './rows.ts'

const READ = { permission: 'project.task.read' } as const
const CREATE = { permission: 'project.task.create' } as const
const UPDATE = { permission: 'project.task.update' } as const
const DELETE = { permission: 'project.task.delete' } as const
const RESOURCE = 'project.task'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const TaskSequence = translated({
  code: RESOURCE,
  pattern: 'GRV-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Görev',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toTask(r: TaskRow): TaskDto {
  return {
    id: r.id,
    number: r.number,
    name: r.name,
    projectId: r.project_id,
    parentId: r.parent_id,
    statusId: r.status_id,
    assigneeId: r.assignee_id,
    priority: r.priority as TaskPriority,
    plannedStart: r.planned_start,
    plannedEnd: r.planned_end,
    estimateHours: r.estimate_hours,
    billable: r.billable === 1,
    description: r.description,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTaskInput(r: InputReader): TaskInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const projectId = r.text('projectId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const parentId = r.text('parentId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const statusId = r.text('statusId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const assigneeId = r.text('assigneeId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const priority = r.text('priority', { required: true, pattern: /^(low|normal|high|urgent)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const plannedStart = r.text('plannedStart', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const plannedEnd = r.text('plannedEnd', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const estimateHours = r.text('estimateHours', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const billable = r.bool('billable') ?? true
  const description = r.text('description', { max: 2000 }) ?? ''
  return {
    name,
    projectId: projectId as string,
    ...(parentId !== undefined ? { parentId } : {}),
    ...(statusId !== undefined ? { statusId } : {}),
    ...(assigneeId !== undefined ? { assigneeId } : {}),
    priority: priority as TaskPriority,
    ...(plannedStart !== undefined ? { plannedStart } : {}),
    ...(plannedEnd !== undefined ? { plannedEnd } : {}),
    ...(estimateHours !== undefined ? { estimateHours } : {}),
    billable,
    description,
  }
}

const columnsOf = (input: TaskInput) => ({
    name: input.name,
    project_id: input.projectId,
    parent_id: input.parentId ?? null,
    status_id: input.statusId ?? null,
    assignee_id: input.assigneeId ?? null,
    priority: input.priority,
    planned_start: input.plannedStart ?? null,
    planned_end: input.plannedEnd ?? null,
    estimate_hours: input.estimateHours ?? null,
    billable: input.billable ? 1 : 0,
    description: input.description ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends TaskInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/task-refs.ts). */
export interface TaskRefs {
  projectId(id: string): Promise<unknown>
  parentId(id: string): Promise<unknown>
  statusId(id: string): Promise<unknown>
  assigneeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: TaskRefs, input: TaskInput, before?: TaskRow, me?: string | null) {
  const links = [
    { path: 'projectId', value: input.projectId, old: before?.project_id, find: refs.projectId },
    { path: 'parentId', value: input.parentId, old: before?.parent_id, find: refs.parentId },
    { path: 'statusId', value: input.statusId, old: before?.status_id, find: refs.statusId },
    { path: 'assigneeId', value: input.assigneeId, old: before?.assignee_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.assigneeId(id)) },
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
export const taskChanges = (before: TaskRow, after: TaskRow) =>
  auditDiff({ ...toTask(before) }, { ...toTask(after) }, ['name', 'projectId', 'parentId', 'statusId', 'assigneeId', 'priority', 'plannedStart', 'plannedEnd', 'estimateHours', 'billable', 'description'])

export function taskQueryHandlers(t: ProjectAppTables) {
  const table = t.tasks
  const list: QueryHandlerRegistration<Record<string, never>, TaskDto[]> = {
    query: ListTasks,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleTask(ctx, t)).map(toTask)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TaskDto>> = {
    query: PageTasks,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await taskScope(ctx, t)], views: { mine: [{ assignee_id: ctx.principal?.userId ?? '' }], open: async () => [{ status_id: { notIn: (await t.taskStatuses.find({ is_done: 1 })).map((x) => x.id) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', name: 'name', projectId: 'project_id', statusId: 'status_id', assigneeId: 'assignee_id' }
      )
      return { ...found, rows: found.rows.map(toTask) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TaskDto> = {
    query: GetTask,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleTask(ctx, t))(row)) throw new NotFoundError(__('Görev bulunamadı.'))
      return toTask(row)
    },
  }
  return [list, page, get]
}

export function taskCommandHandlers(t: ProjectAppTables, refs: TaskRefs) {
  const table = t.tasks
  const create: CommandHandlerRegistration<TaskInput, TaskDto> = {
    command: CreateTask,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readTaskInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await withStatus(t, given)
      await assertRules(t, ctx, input)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: TaskRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(TaskSequence.code),
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      await signalTask(t, ctx, 'create', toTask(row))
      return toTask(row)
    },
  }

  const update: CommandHandlerRegistration<TaskInput & { id: string; version: number }, TaskDto> = {
    command: UpdateTask,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readTaskInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleTask(ctx, t))(before)) throw new NotFoundError(__('Görev bulunamadı.'))
      const input = await withStatus(t, given)
      await assertRules(t, ctx, input, before)
      if (input.parentId === before.id)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'parentId', message: __('kayıt kendisine bağlanamaz') }])
      await assertRefs(refs, input, before, ctx.principal?.userId)
      await checkPredecessors(t, ctx, before, input.statusId ?? null)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: TaskRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, taskChanges(before, after))
      await signalTask(t, ctx, 'update', toTask(after), toTask(before))
      return toTask(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTask,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleTask(ctx, t))(row)) throw new NotFoundError(__('Görev bulunamadı.'))
      try {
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

  const move: CommandHandlerRegistration<{ id: string; statusId: string }, TaskDto> = {
    command: MoveTask,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const statusId = r.text('statusId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
      r.done()
      return { id, statusId }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleTask(ctx, t))(before)) throw new NotFoundError(__('Görev bulunamadı.'))
      if (before.status_id === input.statusId) return toTask(before)
      const project = (await t.projects.findOne({ id: before.project_id }))!
      if (isClosed(project)) throw new ValidationError(__('Kapalı projenin görevi taşınamaz.'), [])
      if (!(await statusesOf(t, project.id)).some((s) => s.id === input.statusId)) throw new ValidationError(__('Bu durum görevin projesinde kullanılmıyor.'), [{ path: 'statusId', message: __('bu projede kullanılmıyor') }])
      await checkPredecessors(t, ctx, before, input.statusId)
      const patch = { status_id: input.statusId, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, before.version, patch)
      const after: TaskRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, taskChanges(before, after))
      await signalTask(t, ctx, 'update', toTask(after), toTask(before))
      return toTask(after)
    },
  }

  return [create, update, remove, move]
}
