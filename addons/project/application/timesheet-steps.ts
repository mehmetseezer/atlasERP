/**
 * Zaman kaydının süreci (Modül Kitapçığı project, kural 2): onaya gönderme, onay, ret ve geri çekme. Tek kayıt,
 * haftalık çizelge ve toplu onay aynı adımı çalıştırır; faturalama billing.ts içindedir.
 */
import { ValidationError, __, sourceText } from '@atlas/kernel'
import { auditDiff, sumDecimals, type HandlerContext } from '@atlas/sdk'
import { TimesheetApprovedV1, TimesheetMachine } from '../contracts/index.ts'
import { managedTime } from './access.ts'
import { watchBudgets } from './budget.ts'
import type { ProjectAppTables, TimesheetRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { closedIssue, isClosed } from './time.ts'

export type TimesheetStepId = (typeof TimesheetMachine.transitions)[number]['id']
const RESOURCE = 'project.timesheet'
const labelOf = (status: string) => TimesheetMachine.states.find((s) => s.id === status)?.label ?? status

export function assertStep(row: TimesheetRow, id: TimesheetStepId) {
  const step = TimesheetMachine.transitions.find((s) => s.id === id)!
  if (!(step.from as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: labelOf(row.status) }), [])
  return step
}

/** Durumu sürüm kontrolüyle yazar ve denetim kaydına işler. */
export async function writeStep(t: ProjectAppTables, ctx: HandlerContext, before: TimesheetRow, version: number, values: Partial<TimesheetRow>): Promise<TimesheetRow> {
  const patch = { ...values, updated_at: ctx.now().toISOString() }
  const after: TimesheetRow = { ...before, ...patch, version: await t.timesheets.updateVersioned({ id: before.id }, version, patch) }
  const seen = (r: TimesheetRow) => ({ status: r.status, rejectReason: r.reject_reason, billRate: r.bill_rate, invoiceId: r.invoice_id })
  ctx.audit.resource(RESOURCE, before.id, auditDiff(seen(before), seen(after), ['status', 'rejectReason', 'billRate', 'invoiceId']))
  return after
}

interface Notice {
  readonly kind: string
  readonly title: string
  readonly link: string
  readonly note?: string
}
/** Kişi ve proje başına tek bildirim: haftanın yedi kaydı yedi bildirim olmaz. */
async function notify(t: ProjectAppTables, ctx: HandlerContext, rows: readonly TimesheetRow[], to: (r: TimesheetRow) => Promise<string>, n: Notice) {
  for (const [projectId, list] of Map.groupBy(rows, (r) => r.project_id)) {
    const project = await t.projects.findOne({ id: projectId })
    const receivers = new Map<string, TimesheetRow[]>()
    for (const r of list) {
      const user = await to(r)
      receivers.set(user, [...(receivers.get(user) ?? []), r])
    }
    for (const [user, own] of receivers)
      await ctx.notifications.notify([user], {
        kind: n.kind,
        title: n.title,
        body: [`${project?.code} · ${project?.name}`, `${sumDecimals(own.map((r) => r.hours)).replace('.', ',')} saat`, n.note].filter(Boolean).join(' · '),
        link: n.link,
        resource: { type: 'project.project', id: projectId },
      })
  }
}

export async function stepTimesheets(
  t: ProjectAppTables,
  ctx: HandlerContext,
  id: Exclude<TimesheetStepId, 'invoice'>,
  items: ReadonlyArray<{ readonly row: TimesheetRow; readonly version: number }>,
  rejectReason = ''
): Promise<TimesheetRow[]> {
  const step = items.map(({ row }) => assertStep(row, id))[0]
  if (!step) return []
  const manages = await managedTime(ctx, t)
  const projectIds = [...new Set(items.map(({ row }) => row.project_id))]
  for (const { row } of items)
    if (!manages(row) && (id === 'approve' || id === 'reject' || (id === 'withdraw' && row.status === 'approved')))
      throw new ValidationError(id === 'withdraw' ? __('Onaylı zamanı yalnızca proje yöneticisi geri alır.') : __('Zamanı projenin yöneticisi onaylar ya da reddeder.'), [])
  if (id === 'submit')
    for (const project of await Promise.all(projectIds.map((projectId) => t.projects.findOne({ id: projectId }))))
      if (project && isClosed(project)) throw new ValidationError(`${project.code}: ${closedIssue(project).message}.`, [])

  // Onay istemeyen şirkette gönderilen kayıt doğrudan onaylanır.
  const approves = id === 'approve' || (id === 'submit' && !(await loadSettings(t.settings)).requireApproval)
  const announceBudget = approves ? await watchBudgets(t, ctx, projectIds) : undefined
  const out: TimesheetRow[] = []
  for (const { row, version } of items) {
    const values: Partial<TimesheetRow> = approves
      ? { status: 'approved', reject_reason: '', cost_rate: (await t.members.findOne({ project_id: row.project_id, user_id: row.user_id }))?.cost_rate ?? null }
      : { status: step.to, reject_reason: rejectReason, cost_rate: null }
    const after = await writeStep(t, ctx, row, version, values)
    if (approves)
      ctx.publish(
        TimesheetApprovedV1,
        { timesheetId: row.id, projectId: row.project_id, ...(row.task_id ? { taskId: row.task_id } : {}), userId: row.user_id, workDate: row.work_date, hours: row.hours, billable: row.billable === 1 },
        { aggregateId: row.id }
      )
    out.push(after)
  }
  await announceBudget?.()
  if (id === 'submit' && !approves)
    await notify(t, ctx, out, async (r) => (await t.projects.findOne({ id: r.project_id }))!.manager_user_id, {
      kind: 'project.timesheet-submitted',
      title: sourceText('Onayınızı bekleyen zaman kayıtları'),
      link: '/project/timesheets/approvals',
    })
  if (id === 'reject')
    await notify(t, ctx, out, async (r) => r.user_id, { kind: 'project.timesheet-rejected', title: sourceText('Zaman kaydınız reddedildi'), link: '/project/timesheets?mine=1', note: rejectReason })
  return out
}
