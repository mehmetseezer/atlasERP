/**
 * Görevler: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { TaskDoneV1, type TaskDto } from '../contracts/index.ts'
import { reachMilestone } from './milestone-steps.ts'
import type { ProjectAppTables } from './rows.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type TaskSignal = 'create' | 'update'

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: TaskDto): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: [record.number, record.name].filter(Boolean).join(' · '),
      link: `/project/tasks/${record.id}`,
      resource: { type: 'project.task', id: record.id },
    })
}

export async function signalTask(t: ProjectAppTables, ctx: HandlerContext, on: TaskSignal, after: TaskDto, before?: TaskDto): Promise<void> {
  if (before?.statusId !== after.statusId) {
    const done = async (id: string | null | undefined) => !!id && (await t.taskStatuses.findOne({ id }))?.is_done === 1
    if ((await done(after.statusId)) && !(await done(before?.statusId))) {
      for (const milestone of await t.milestones.find({ task_id: after.id, status: 'planned' })) await reachMilestone(t, ctx, milestone, milestone.version)
      ctx.publish(TaskDoneV1, { taskId: after.id, projectId: after.projectId, ...(after.assigneeId ? { assigneeId: after.assigneeId } : {}) }, { aggregateId: after.id })
    }
  }
  if (on === 'create') await notify(ctx, [after.assigneeId], 'project.task-assigned', sourceText('Size yeni görev atandı'), after)
  if (before && before.assigneeId !== after.assigneeId) await notify(ctx, [before.assigneeId, after.assigneeId], 'project.task-reassigned', sourceText('Görevin sorumlusu değişti'), after)
}
