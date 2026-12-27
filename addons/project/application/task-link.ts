/**
 * Görev bağımlılıkları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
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
  CreateTaskLink,
  DeleteTaskLink,
  GetTaskLink,
  ListTaskLinks,
  PageTaskLinks,
  UpdateTaskLink,
  type TaskLinkDto,
  type TaskLinkInput,
} from '../contracts/index.ts'
import { closesLoop } from '../domain/schedule.ts'
import { openProject } from './item-rules.ts'
import { projectItemScope, visibleItem } from './access.ts'
import type { ProjectAppTables, TaskLinkRow } from './rows.ts'

export type { TaskLinkRow } from './rows.ts'

const READ = { permission: 'project.task-link.read' } as const
const CREATE = { permission: 'project.task-link.create' } as const
const UPDATE = { permission: 'project.task-link.update' } as const
const DELETE = { permission: 'project.task-link.delete' } as const
const RESOURCE = 'project.task-link'


export function toTaskLink(r: TaskLinkRow): TaskLinkDto {
  return {
    id: r.id,
    fromTaskId: r.from_task_id,
    toTaskId: r.to_task_id,
    lagDays: r.lag_days,
    projectId: r.project_id,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTaskLinkInput(r: InputReader): TaskLinkInput {
  const fromTaskId = r.text('fromTaskId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const toTaskId = r.text('toTaskId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const lagDays = r.int('lagDays', { required: true, min: 0, max: 365 })
  return {
    fromTaskId: fromTaskId as string,
    toTaskId: toTaskId as string,
    lagDays: lagDays as number,
  }
}

const columnsOf = (input: TaskLinkInput) => ({
    from_task_id: input.fromTaskId,
    to_task_id: input.toTaskId,
    lag_days: input.lagDays,
})

/** Birlikte benzersiz alanlar; biri boşsa kayıt kurala girmez. Eşzamanlı kaydı tablodaki benzersiz indeks durdurur. */
async function assertUniqueSets(table: ScopedTable<TaskLinkRow>, input: TaskLinkInput, selfId?: string) {
  const sets: ReadonlyArray<{ where: Partial<TaskLinkRow>; paths: readonly string[]; message: string }> = [
    { where: { from_task_id: input.fromTaskId, to_task_id: input.toTaskId }, paths: ['fromTaskId', 'toTaskId'], message: __('aynı Öncül görev + Ardıl görev ile kayıt var') },
  ]
  for (const { where, paths, message } of sets) {
    if (Object.values(where).some((v) => v === null || v === '')) continue
    const clash = await table.findOne(where)
    if (clash && clash.id !== selfId) throw new ValidationError(__('Geçersiz girdi'), paths.map((path) => ({ path, message })))
  }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/task-link-refs.ts). */
export interface TaskLinkRefs {
  fromTaskId(id: string): Promise<unknown>
  toTaskId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TaskLinkRefs, input: TaskLinkInput, before?: TaskLinkRow) {
  const links = [
    { path: 'fromTaskId', value: input.fromTaskId, old: before?.from_task_id, find: refs.fromTaskId },
    { path: 'toTaskId', value: input.toTaskId, old: before?.to_task_id, find: refs.toTaskId },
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

/** İki görev aynı açık projede; bağ kendine ve zincirine dönmez. Projenin kimliğini döner. */
async function projectOf(t: ProjectAppTables, ctx: HandlerContext, input: TaskLinkInput, selfId?: string): Promise<string> {
  const issues: Array<{ path: string; message: string }> = []
  const from = await t.tasks.findOne({ id: input.fromTaskId })
  const to = await t.tasks.findOne({ id: input.toTaskId })
  if (!from || !to) throw new ValidationError(__('Geçersiz girdi'), [{ path: from ? 'toTaskId' : 'fromTaskId', message: __('kayıt bulunamadı') }])
  if (from.id === to.id) issues.push({ path: 'toTaskId', message: __('görev kendisine bağlanamaz') })
  else if (from.project_id !== to.project_id) issues.push({ path: 'toTaskId', message: __('iki görev aynı projede olmalı') })
  else {
    const links = (await t.taskLinks.find({ project_id: from.project_id })).filter((l) => l.id !== selfId)
    if (closesLoop(links.map((l) => ({ from: l.from_task_id, to: l.to_task_id, lagDays: l.lag_days })), from.id, to.id))
      issues.push({ path: 'toTaskId', message: __('bağımlılık döngü oluşturuyor') })
  }
  const closed: typeof issues = []
  await openProject(t, ctx, from.project_id, closed)
  issues.push(...closed.map((i) => ({ ...i, path: 'fromTaskId' })))
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
  return from.project_id
}

export function taskLinkQueryHandlers(t: ProjectAppTables) {
  const table = t.taskLinks
  const list: QueryHandlerRegistration<Record<string, never>, TaskLinkDto[]> = {
    query: ListTaskLinks,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).map(toTaskLink)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TaskLinkDto>> = {
    query: PageTaskLinks,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await projectItemScope<TaskLinkRow>(ctx, t)], views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { fromTaskId: 'from_task_id', toTaskId: 'to_task_id', projectId: 'project_id' }
      )
      return { ...found, rows: found.rows.map(toTaskLink) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TaskLinkDto> = {
    query: GetTaskLink,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Görev bağımlılığı bulunamadı.'))
      return toTaskLink(row)
    },
  }
  return [list, page, get]
}

export function taskLinkCommandHandlers(t: ProjectAppTables, refs: TaskLinkRefs) {
  const table = t.taskLinks
  const create: CommandHandlerRegistration<TaskLinkInput, TaskLinkDto> = {
    command: CreateTaskLink,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readTaskLinkInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUniqueSets(table, input)
      await assertRefs(refs, input)
      const projectId = await projectOf(t, ctx, input)
      const now = ctx.now().toISOString()
      const row: TaskLinkRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        project_id: projectId,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toTaskLink(row)
    },
  }

  const update: CommandHandlerRegistration<TaskLinkInput & { id: string; version: number }, TaskLinkDto> = {
    command: UpdateTaskLink,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTaskLinkInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleItem(ctx, t))(before)) throw new NotFoundError(__('Görev bağımlılığı bulunamadı.'))
      await assertUniqueSets(table, input, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), project_id: await projectOf(t, ctx, input, before.id), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toTaskLink({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTaskLink,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Görev bağımlılığı bulunamadı.'))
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

  return [create, update, remove]
}
