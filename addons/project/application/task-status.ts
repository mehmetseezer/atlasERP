/**
 * Görev durumları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateTaskStatus,
  DeleteTaskStatus,
  GetTaskStatus,
  ListTaskStatuses,
  UpdateTaskStatus,
  DefaultTaskStatuses,
  LoadDefaultTaskStatuses,
  type TaskStatusDto,
  type TaskStatusInput,
} from '../contracts/index.ts'
import { visibleProject } from './access.ts'
import type { ProjectAppTables, TaskStatusRow } from './rows.ts'

export type { TaskStatusRow } from './rows.ts'

const READ = { permission: 'project.task-status.read' } as const
const CREATE = { permission: 'project.task-status.create' } as const
const UPDATE = { permission: 'project.task-status.update' } as const
const DELETE = { permission: 'project.task-status.delete' } as const
const RESOURCE = 'project.task-status'
const CODE = /^[A-Z0-9_-]+$/

export function toTaskStatus(r: TaskStatusRow): TaskStatusDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    sequence: r.sequence,
    isDone: r.is_done === 1,
    projectId: r.project_id,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTaskStatusInput(r: InputReader): TaskStatusInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const sequence = r.int('sequence', { required: true, min: 0 })
  const isDone = r.bool('isDone') ?? false
  const projectId = r.text('projectId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  return {
    code,
    name,
    sequence: sequence as number,
    isDone,
    ...(projectId !== undefined ? { projectId } : {}),
  }
}

const columnsOf = (input: TaskStatusInput) => ({
    code: input.code,
    name: input.name,
    sequence: input.sequence,
    is_done: input.isDone ? 1 : 0,
    project_id: input.projectId ?? null,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<TaskStatusRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/task-status-refs.ts). */
export interface TaskStatusRefs {
  projectId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TaskStatusRefs, input: TaskStatusInput, before?: TaskStatusRow) {
  const links = [
    { path: 'projectId', value: input.projectId, old: before?.project_id, find: refs.projectId },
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

export function taskStatusQueryHandlers(table: ScopedTable<TaskStatusRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TaskStatusDto[]> = {
    query: ListTaskStatuses,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['sequence', 'asc'], ['code', 'asc']] })).map(toTaskStatus)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TaskStatusDto> = {
    query: GetTaskStatus,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Görev durumu bulunamadı.'))
      return toTaskStatus(row)
    },
  }
  return [list, get]
}

/** Durum bir projeye ancak o proje görülüyorsa ve başka projenin görevi bu durumda değilse ayrılır. */
async function assertProject(t: ProjectAppTables, ctx: HandlerContext, input: TaskStatusInput, before?: TaskStatusRow) {
  if (!input.projectId || input.projectId === before?.project_id) return
  const fail = (message: string) => new ValidationError(__('Geçersiz girdi'), [{ path: 'projectId', message }])
  const project = await t.projects.findOne({ id: input.projectId })
  if (!project || !(await visibleProject(ctx, t))(project)) throw fail(__('kayıt bulunamadı'))
  if (before && (await t.tasks.find({ status_id: before.id })).some((x) => x.project_id !== input.projectId)) throw fail(__('başka projelerin görevleri bu durumda'))
}

export function taskStatusCommandHandlers(t: ProjectAppTables, refs: TaskStatusRefs) {
  const table = t.taskStatuses
  const create: CommandHandlerRegistration<TaskStatusInput, TaskStatusDto> = {
    command: CreateTaskStatus,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readTaskStatusInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      await assertProject(t, ctx, input)
      const now = ctx.now().toISOString()
      const row: TaskStatusRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toTaskStatus(row)
    },
  }

  const update: CommandHandlerRegistration<TaskStatusInput & { id: string; version: number }, TaskStatusDto> = {
    command: UpdateTaskStatus,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTaskStatusInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Görev durumu bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      await assertProject(t, ctx, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toTaskStatus({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTaskStatus,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Görev durumu bulunamadı.'))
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

  const loadDefaults: CommandHandlerRegistration<Record<string, never>, { added: number }> = {
    command: LoadDefaultTaskStatuses,
    access: CREATE,
    async handle(_input, ctx) {
      let added = 0
      for (const seed of DefaultTaskStatuses) {
        if (await table.findOne({ code: seed.code })) continue
        const now = ctx.now().toISOString()
        const id = ctx.newId()
        await table.insert({
          id,
          company_id: ctx.companyId!,
          ...columnsOf(seed),
          version: 1,
          created_at: now,
          updated_at: now,
        })
        ctx.audit.resource(RESOURCE, id)
        added++
      }
      return { added }
    },
  }

  return [create, update, remove, loadDefaults]
}
