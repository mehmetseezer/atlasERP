/** Haftalık zaman çizelgesi ve toplu onay: kişi haftasını tek tabloda girer, yönetici kayıtları birlikte sonuçlandırır. */
import { AuthorizationError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ApproveTimesheets,
  GetTimesheetWeek,
  ListPendingTimesheets,
  RejectTimesheets,
  SaveTimesheetWeek,
  type TimesheetDto,
  type TimesheetWeekDto,
  type TimesheetWeekInput,
  type WeekRowDto,
} from '../contracts/index.ts'
import { addDays, hours, hoursText, isDate, mondayOf, sumHours, weekDays } from '../domain/time.ts'
import { managedTime, visibleTimesheet, worksOn } from './access.ts'
import type { ProjectAppTables, TimesheetRow } from './rows.ts'
import { assertDay, checkTime, isClosed } from './time.ts'
import { addTimesheet, toTimesheet } from './timesheet.ts'
import { stepTimesheets } from './timesheet-steps.ts'

const HOURS = /^\d{1,3}([.,]\d{1,4})?$/
const MAX_ROWS = 100
export const MAX_IDS = 500

const keyOf = (projectId: string, taskId: string | null | undefined) => (taskId ? `${projectId}|${taskId}` : projectId)

function personOf(ctx: Pick<HandlerContext, 'principal'>): string {
  const me = ctx.principal?.userId
  if (!me) throw new AuthorizationError(__('Zaman çizelgesi oturum açmış kullanıcıya aittir.'))
  return me
}

const ownWeek = async (t: ProjectAppTables, me: string, from: string) =>
  (await t.timesheets.find({ user_id: me }, { orderBy: [['created_at', 'asc']] })).filter((r) => r.work_date >= from && r.work_date <= addDays(from, 6))

/** Kişinin zaman yazabildiği proje ve bitmemiş görevler */
async function choicesFor(t: ProjectAppTables, me: string) {
  const done = new Set((await t.taskStatuses.find({ is_done: 1 })).map((s) => s.id))
  const tasks = Map.groupBy((await t.tasks.find({}, { orderBy: [['number', 'asc']] })).filter((x) => !x.status_id || !done.has(x.status_id)), (x) => x.project_id)
  const out: Array<{ value: string; label: string }> = []
  for (const p of await t.projects.find({}, { orderBy: [['code', 'asc']] })) {
    if (isClosed(p) || !(await worksOn(t, p, me))) continue
    out.push({ value: p.id, label: `${p.code} · ${p.name}` })
    for (const x of tasks.get(p.id) ?? []) out.push({ value: keyOf(p.id, x.id), label: `${p.code} · ${x.number} ${x.name}` })
  }
  return out
}

async function weekOf(t: ProjectAppTables, me: string, from: string): Promise<TimesheetWeekDto> {
  const days = weekDays(from)
  const rows = await ownWeek(t, me, from)
  const choices = await choicesFor(t, me)
  const open = new Set(choices.map((c) => c.value))
  const groups = Map.groupBy(rows, (r) => keyOf(r.project_id, r.task_id))
  // Geçen hafta çalışılan işler boş satır olarak gelir; kişi yeniden seçmez.
  for (const r of await ownWeek(t, me, addDays(from, -7))) {
    const key = keyOf(r.project_id, r.task_id)
    if (!groups.has(key) && open.has(key)) groups.set(key, [])
  }
  // Kişiye atanmış ve bu hafta süren işler de hazır gelir; henüz başlamayacak iş gelmez.
  const doneStatuses = new Set((await t.taskStatuses.find({ is_done: 1 })).map((s) => s.id))
  const running = new Set((await t.projects.find({ status: 'active' })).map((p) => p.id))
  for (const x of await t.tasks.find({ assignee_id: me }, { orderBy: [['planned_end', 'asc']] })) {
    const key = keyOf(x.project_id, x.id)
    if (running.has(x.project_id) && !doneStatuses.has(x.status_id ?? '') && open.has(key) && !groups.has(key) && x.planned_start && x.planned_start <= days[6]!) groups.set(key, [])
  }
  const list: WeekRowDto[] = []
  for (const [key, own] of groups) {
    const [projectId = '', taskId = null] = key.split('|')
    const project = await t.projects.findOne({ id: projectId })
    const task = taskId ? await t.tasks.findOne({ id: taskId }) : undefined
    list.push({
      projectId,
      taskId,
      label: `${project?.code} · ${task ? `${task.number} ${task.name}` : project?.name}`,
      cells: days.map((day) => {
        const of = own.filter((r) => r.work_date === day)
        const drafts = of.filter((r) => r.status === 'draft')
        const locked = of.filter((r) => r.status !== 'draft')
        const text = (x: readonly TimesheetRow[]) => (x.length ? hoursText(sumHours(x.map((r) => r.hours))) : '')
        return { draft: text(drafts), locked: text(locked), several: drafts.length > 1 }
      }),
      total: hoursText(sumHours(own.map((r) => r.hours))),
    })
  }
  return {
    from,
    days,
    rows: list.sort((a, b) => a.label.localeCompare(b.label, 'tr')),
    dayTotals: days.map((day) => hoursText(sumHours(rows.filter((r) => r.work_date === day).map((r) => r.hours)))),
    total: hoursText(sumHours(rows.map((r) => r.hours))),
    drafts: rows.filter((r) => r.status === 'draft').length,
    rejected: rows.filter((r) => r.status === 'draft' && r.reject_reason).map((r) => ({ id: r.id, workDate: r.work_date, reason: r.reject_reason })),
    choices,
  }
}

function readWeek(input: unknown): TimesheetWeekInput {
  const r = new InputReader(input)
  const from = r.text('from', { required: true, max: 10 }) ?? ''
  if (from && (!isDate(from) || mondayOf(from) !== from)) r.issues.push({ path: 'from', message: __('haftanın pazartesisi olmalı') })
  const submit = r.bool('submit') ?? false
  const given = (input as { rows?: unknown } | null)?.rows
  if (!Array.isArray(given) || given.length > MAX_ROWS) r.issues.push({ path: 'rows', message: __('en çok {MAX_ROWS} satırlık liste olmalı', { MAX_ROWS }) })
  const seen = new Set<string>()
  const rows = (Array.isArray(given) ? given.slice(0, MAX_ROWS) : []).map((raw: unknown, i) => {
    const line = new InputReader(raw)
    const projectId = line.text('projectId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
    const taskId = line.text('taskId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
    const cells = (raw as { hours?: unknown } | null)?.hours
    const list = Array.isArray(cells) ? cells.slice(0, 7).map((v) => String(v ?? '').trim()) : []
    while (list.length < 7) list.push('')
    list.forEach((v, day) => {
      if (v && !HOURS.test(v)) line.issues.push({ path: `hours.${day}`, message: __('saat olarak sayı, ör. 7,5') })
    })
    const key = keyOf(projectId, taskId)
    if (projectId && seen.has(key)) line.issues.push({ path: 'projectId', message: __('bu iş tabloda zaten var') })
    seen.add(key)
    r.absorb(`rows.${i}`, line)
    return { projectId, ...(taskId ? { taskId } : {}), hours: list.map((v) => v.replace(',', '.')) }
  })
  r.done()
  return { from, rows, submit }
}

export function readIds(r: InputReader): string[] {
  const ids = r.list('ids', { pattern: ID, max: MAX_IDS })
  if (!ids.length) r.issues.push({ path: 'ids', message: __('en az bir kayıt seçin') })
  return ids
}

/** Seçilen kayıtlar kilitlenir; görülemeyen kayıt bulunamaz sayılır. */
export async function pickTimesheets(t: ProjectAppTables, ctx: HandlerContext, ids: readonly string[]): Promise<TimesheetRow[]> {
  const visible = await visibleTimesheet(ctx, t)
  const rows: TimesheetRow[] = []
  for (const id of ids) {
    const row = await t.timesheets.lockForUpdate({ id })
    if (!row || !visible(row)) throw new NotFoundError(__('Zaman kaydı bulunamadı.'))
    rows.push(row)
  }
  return rows
}

export function timesheetWeekQueryHandlers(t: ProjectAppTables) {
  const week: QueryHandlerRegistration<{ date?: string }, TimesheetWeekDto> = {
    query: GetTimesheetWeek,
    access: { permission: 'project.timesheet.read' },
    validate(input) {
      const r = new InputReader(input)
      const date = r.text('date', { max: 10 })
      if (date && !isDate(date)) r.issues.push({ path: 'date', message: __('YYYY-AA-GG biçiminde tarih') })
      r.done()
      return date ? { date } : {}
    },
    handle: (input, ctx) => weekOf(t, personOf(ctx), mondayOf(input.date ?? localDate(ctx.now()))),
  }
  const pending: QueryHandlerRegistration<Record<string, never>, TimesheetDto[]> = {
    query: ListPendingTimesheets,
    access: { permission: 'project.timesheet.approve' },
    async handle(_input, ctx) {
      return (await t.timesheets.find({ status: 'submitted' }, { orderBy: [['work_date', 'asc'], ['created_at', 'asc']] })).filter(await managedTime(ctx, t)).map(toTimesheet)
    },
  }
  return [week, pending]
}

export function timesheetWeekCommandHandlers(t: ProjectAppTables) {
  const save: CommandHandlerRegistration<TimesheetWeekInput, { saved: number; submitted: number }> = {
    command: SaveTimesheetWeek,
    access: { permission: 'project.timesheet.create' },
    validate: readWeek,
    async handle(input, ctx) {
      const me = personOf(ctx)
      if (input.submit && !(await ctx.can('project.timesheet.submit'))) throw new AuthorizationError(__('Onaya göndermek için "Zaman kaydı: Onaya gönder" izni gerekir.'))
      const days = weekDays(input.from)
      const drafts = Map.groupBy((await ownWeek(t, me, input.from)).filter((r) => r.status === 'draft'), (r) => `${keyOf(r.project_id, r.task_id)}@${r.work_date}`)
      const issues: Array<{ path: string; message: string }> = []
      const touched = new Map<string, string>()
      let saved = 0
      for (const [i, line] of input.rows.entries())
        for (const [d, text] of line.hours.entries()) {
          const day = days[d]!
          const path = `rows.${i}.hours.${d}`
          const existing = drafts.get(`${keyOf(line.projectId, line.taskId)}@${day}`) ?? []
          const value = hours(text || '0')
          if (value.equals(sumHours(existing.map((r) => r.hours)))) continue
          if (existing.length > 1) {
            issues.push({ path, message: __('bu günde birden çok kayıt var; Zaman kayıtları listesinden düzenleyin') })
            continue
          }
          const [row] = existing
          if (row && value.isZero()) {
            await t.timesheets.delete({ id: row.id })
            await ctx.customFields.remove('project.timesheet', row.id)
            ctx.audit.resource('project.timesheet', row.id)
          } else {
            const plan = { project_id: line.projectId, task_id: line.taskId ?? null, user_id: me, work_date: day, hours: hoursText(value), billable: row ? row.billable : 1 }
            const found = (await checkTime(t, plan)).issues
            if (found.length) {
              // Proje ve görev hatası satırın, süre hatası hücrenin yanında görünür.
              issues.push(...found.map((x) => ({ path: x.path === 'hours' ? path : `rows.${i}.projectId`, message: x.message })))
              continue
            }
            if (row) {
              await t.timesheets.updateVersioned({ id: row.id }, row.version, { hours: plan.hours, updated_at: ctx.now().toISOString() })
              ctx.audit.resource('project.timesheet', row.id, { hours: { before: row.hours, after: plan.hours } })
            } else
              await addTimesheet(t, ctx, { projectId: line.projectId, ...(line.taskId ? { taskId: line.taskId } : {}), userId: me, workDate: day, hours: plan.hours, billable: true })
            touched.set(day, path)
          }
          saved++
        }
      if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
      for (const [day, path] of touched) await assertDay(t, me, day, path)
      if (!input.submit) return { saved, submitted: 0 }
      const waiting = (await ownWeek(t, me, input.from)).filter((r) => r.status === 'draft')
      if (!waiting.length) throw new ValidationError(__('Bu haftada onaya gönderilecek taslak yok.'), [])
      await stepTimesheets(t, ctx, 'submit', waiting.map((row) => ({ row, version: row.version })))
      return { saved, submitted: waiting.length }
    },
  }
  const decide = <I extends { readonly ids: readonly string[] }>(command: CommandHandlerRegistration<I, { count: number }>['command'], id: 'approve' | 'reject'): CommandHandlerRegistration<I, { count: number }> => ({
    command,
    access: { permission: `project.timesheet.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const ids = readIds(r)
      const rejectReason = id === 'reject' ? (r.text('rejectReason', { required: true, max: 200 }) ?? '') : ''
      r.done()
      return { ids, rejectReason } as unknown as I
    },
    async handle(input, ctx) {
      const rows = await pickTimesheets(t, ctx, input.ids)
      await stepTimesheets(t, ctx, id, rows.map((row) => ({ row, version: row.version })), (input as { rejectReason?: string }).rejectReason)
      return { count: rows.length }
    },
  })
  return [save, decide(ApproveTimesheets, 'approve'), decide(RejectTimesheets, 'reject')]
}
