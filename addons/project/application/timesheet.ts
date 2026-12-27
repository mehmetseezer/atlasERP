/**
 * Zaman kayıtları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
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
} from '@atlas/sdk'
import {
  CreateTimesheet,
  DeleteTimesheet,
  GetTimesheet,
  ListTimesheets,
  UpdateTimesheet,
  LogTime,
  SubmitTimesheet,
  ApproveTimesheet,
  RejectTimesheet,
  WithdrawTimesheet,
  TimesheetMachine,
  PageTimesheets,
  type TimesheetStatus,
  type TimesheetSource,
  type TimesheetDto,
  type TimesheetInput,
} from '../contracts/index.ts'
import { managedTime, visibleTimesheet, timesheetScope } from './access.ts'
import { assertDay, assertTime } from './time.ts'
import { stepTimesheets, type TimesheetStepId } from './timesheet-steps.ts'
import type { ProjectAppTables, TimesheetRow } from './rows.ts'

export type { TimesheetRow } from './rows.ts'

const READ = { permission: 'project.timesheet.read' } as const
const CREATE = { permission: 'project.timesheet.create' } as const
const UPDATE = { permission: 'project.timesheet.update' } as const
const DELETE = { permission: 'project.timesheet.delete' } as const
const RESOURCE = 'project.timesheet'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toTimesheet(r: TimesheetRow): TimesheetDto {
  return {
    id: r.id,
    projectId: r.project_id,
    taskId: r.task_id,
    userId: r.user_id,
    workDate: r.work_date,
    hours: r.hours,
    billable: r.billable === 1,
    description: r.description,
    source: r.source as TimesheetSource,
    billRate: r.bill_rate,
    invoiceId: r.invoice_id,
    rejectReason: r.reject_reason,
    status: r.status as TimesheetStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTimesheetInput(r: InputReader): TimesheetInput {
  const projectId = r.text('projectId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const taskId = r.text('taskId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const userId = r.text('userId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const workDate = r.text('workDate', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const hours = r.text('hours', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const billable = r.bool('billable') ?? true
  const description = r.text('description', { max: 200 }) ?? ''
  const source = r.text('source', { pattern: /^(manual|helpdesk)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  return {
    projectId: projectId as string,
    ...(taskId !== undefined ? { taskId } : {}),
    userId: userId as string,
    workDate: workDate as string,
    hours: hours as string,
    billable,
    description,
    ...(source !== undefined ? { source: source as TimesheetSource } : {}),
  }
}

const columnsOf = (input: TimesheetInput) => ({
    project_id: input.projectId,
    task_id: input.taskId ?? null,
    user_id: input.userId,
    work_date: input.workDate,
    hours: input.hours,
    billable: input.billable ? 1 : 0,
    description: input.description ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends TimesheetInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/timesheet-refs.ts). */
export interface TimesheetRefs {
  projectId(id: string): Promise<unknown>
  taskId(id: string): Promise<unknown>
  userId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: TimesheetRefs, input: TimesheetInput, before?: TimesheetRow, me?: string | null) {
  const links = [
    { path: 'projectId', value: input.projectId, old: before?.project_id, find: refs.projectId },
    { path: 'taskId', value: input.taskId, old: before?.task_id, find: refs.taskId },
    { path: 'userId', value: input.userId, old: before?.user_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.userId(id)) },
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

/** Kişi zamanı kendine yazar; başkasının zamanını yalnızca projenin yöneticisi yazar. */
async function assertPerson(ctx: HandlerContext, t: ProjectAppTables, input: Pick<TimesheetInput, 'userId' | 'projectId'>) {
  if (input.userId === ctx.principal?.userId || (await managedTime(ctx, t))({ project_id: input.projectId })) return
  throw new ValidationError(__('Geçersiz girdi'), [{ path: 'userId', message: __('başkasının zamanını yalnızca proje yöneticisi girer') }])
}

/** Geçmişte görünen alan farkı */
export const timesheetChanges = (before: TimesheetRow, after: TimesheetRow) =>
  auditDiff({ ...toTimesheet(before) }, { ...toTimesheet(after) }, ['projectId', 'taskId', 'userId', 'workDate', 'hours', 'billable', 'description', 'source', 'billRate', 'invoiceId', 'rejectReason', 'status'])

export const statusLabel = (id: string) => TimesheetMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: TimesheetRow) {
  if (row.status !== TimesheetMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(TimesheetMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Durum geçişi: kural ve kayıt timesheet-steps.ts içindedir; toplu işlemler de aynı adımı çalıştırır. */
function transition(
  t: ProjectAppTables,
  command: CommandHandlerRegistration<StepInput, TimesheetDto>['command'],
  id: Exclude<TimesheetStepId, 'invoice'>
): CommandHandlerRegistration<StepInput, TimesheetDto> {
  return {
    command: command,
    access: { permission: `project.timesheet.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const rejectReason = id === 'reject' ? (r.text('rejectReason', { required: true, max: 200 }) ?? '') : ''
      r.done()
      return { id: recordId, version, rejectReason }
    },
    async handle(input, ctx) {
      const before = await t.timesheets.lockForUpdate({ id: input.id })
      if (!before || !(await visibleTimesheet(ctx, t))(before)) throw new NotFoundError(__('Zaman kaydı bulunamadı.'))
      const [after] = await stepTimesheets(t, ctx, id, [{ row: before, version: input.version }], input.rejectReason)
      return toTimesheet(after!)
    },
  }
}
interface StepInput {
  readonly id: string
  readonly version: number
  /** Yalnızca rette */
  readonly rejectReason?: string
}

/** Yeni taslak kayıt: ekran, haftalık çizelge ve LogTime aynı yoldan yazar. */
export async function addTimesheet(t: ProjectAppTables, ctx: HandlerContext, input: TimesheetInput): Promise<TimesheetRow> {
  const columns = columnsOf(input)
  const { billable } = await assertTime(t, columns)
  const now = ctx.now().toISOString()
  const row: TimesheetRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    ...columns,
    billable,
    source: input.source ?? 'manual',
    bill_rate: null,
    cost_rate: null,
    invoice_id: '',
    reject_reason: '',
    status: TimesheetMachine.initial,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await t.timesheets.insert(row)
  ctx.audit.resource(RESOURCE, row.id)
  return row
}

export function timesheetQueryHandlers(t: ProjectAppTables) {
  const table = t.timesheets
  const list: QueryHandlerRegistration<Record<string, never>, TimesheetDto[]> = {
    query: ListTimesheets,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['work_date', 'desc'], ['created_at', 'desc']] })).filter(await visibleTimesheet(ctx, t)).map(toTimesheet)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TimesheetDto>> = {
    query: PageTimesheets,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await timesheetScope(ctx, t)], views: { mine: [{ user_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(TimesheetMachine) } }] }, orderBy: [['work_date', 'desc'], ['created_at', 'desc']] },
        grid,
        { projectId: 'project_id', taskId: 'task_id', userId: 'user_id' }
      )
      return { ...found, rows: found.rows.map(toTimesheet) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TimesheetDto> = {
    query: GetTimesheet,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleTimesheet(ctx, t))(row)) throw new NotFoundError(__('Zaman kaydı bulunamadı.'))
      return toTimesheet(row)
    },
  }
  return [list, page, get]
}

export function timesheetCommandHandlers(t: ProjectAppTables, refs: TimesheetRefs) {
  const table = t.timesheets
  const create: CommandHandlerRegistration<TimesheetInput, TimesheetDto> = {
    command: CreateTimesheet,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readTimesheetInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertPerson(ctx, t, input)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const row = await addTimesheet(t, ctx, input)
      await assertDay(t, row.user_id, row.work_date)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      return toTimesheet(row)
    },
  }

  const update: CommandHandlerRegistration<TimesheetInput & { id: string; version: number }, TimesheetDto> = {
    command: UpdateTimesheet,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readTimesheetInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleTimesheet(ctx, t))(before)) throw new NotFoundError(__('Zaman kaydı bulunamadı.'))
      assertEditable(before)
      await assertPerson(ctx, t, input)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const columns = columnsOf(input)
      const patch = { ...columns, ...(await assertTime(t, columns)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await assertDay(t, patch.user_id, patch.work_date)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: TimesheetRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, timesheetChanges(before, after))
      return toTimesheet(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTimesheet,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleTimesheet(ctx, t))(row)) throw new NotFoundError(__('Zaman kaydı bulunamadı.'))
      assertEditable(row)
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

  const logTime: CommandHandlerRegistration<TimesheetInput, TimesheetDto> = { ...create, command: LogTime }

  return [create, update, remove, transition(t, SubmitTimesheet, 'submit'), transition(t, ApproveTimesheet, 'approve'), transition(t, RejectTimesheet, 'reject'), transition(t, WithdrawTimesheet, 'withdraw'), logTime]
}
