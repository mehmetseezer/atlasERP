/** Kilometre taşına ulaşma: düğme ve bağlı görevin bitmesi aynı adımı çalıştırır. */
import { sourceText } from '@atlas/kernel'
import { auditDiff, localDate, type HandlerContext } from '@atlas/sdk'
import { MilestoneReachedV1, type MilestoneDto, type MilestoneStatus } from '../contracts/index.ts'
import type { MilestoneRow, ProjectAppTables } from './rows.ts'

const RESOURCE = 'project.milestone'

export function toMilestone(r: MilestoneRow): MilestoneDto {
  return {
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    dueDate: r.due_date,
    amount: r.amount,
    taskId: r.task_id,
    reachedOn: r.reached_on,
    invoiceId: r.invoice_id,
    notes: r.notes,
    status: r.status as MilestoneStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Geçmişte görünen alan farkı */
export const milestoneChanges = (before: MilestoneRow, after: MilestoneRow) =>
  auditDiff({ ...toMilestone(before) }, { ...toMilestone(after) }, ['projectId', 'name', 'dueDate', 'amount', 'taskId', 'reachedOn', 'invoiceId', 'notes', 'status'])

export async function writeMilestone(t: ProjectAppTables, ctx: HandlerContext, before: MilestoneRow, version: number, values: Partial<MilestoneRow>): Promise<MilestoneRow> {
  const patch = { ...values, updated_at: ctx.now().toISOString() }
  const after: MilestoneRow = { ...before, ...patch, version: await t.milestones.updateVersioned({ id: before.id }, version, patch) }
  ctx.audit.resource(RESOURCE, after.id, milestoneChanges(before, after))
  return after
}

export async function reachMilestone(t: ProjectAppTables, ctx: HandlerContext, before: MilestoneRow, version: number): Promise<MilestoneRow> {
  const after = await writeMilestone(t, ctx, before, version, { status: 'reached', reached_on: localDate(ctx.now()) })
  ctx.publish(MilestoneReachedV1, { milestoneId: after.id, projectId: after.project_id, name: after.name }, { aggregateId: after.id })
  const project = (await t.projects.findOne({ id: after.project_id }))!
  await ctx.notifications.notify([project.manager_user_id], {
    kind: 'project.milestone-reached',
    title: sourceText('Kilometre taşına ulaşıldı'),
    body: `${project.code} · ${after.name}`,
    link: `/project/milestones/${after.id}`,
    resource: { type: RESOURCE, id: after.id },
  })
  return after
}
