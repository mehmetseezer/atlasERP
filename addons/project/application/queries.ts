/** Carinin projeleri ve göreve yazılan süre. */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetTaskTime, ListProjectsByPartner, type ProjectDto } from '../contracts/index.ts'
import { hoursText, sumHours } from '../domain/time.ts'
import { visibleProject, visibleTask } from './access.ts'
import { toProject } from './project.ts'
import type { ProjectAppTables } from './rows.ts'

export function lookupQueryHandlers(t: ProjectAppTables) {
  const byPartner: QueryHandlerRegistration<{ partnerId: string }, ProjectDto[]> = {
    query: ListProjectsByPartner,
    access: { permission: 'project.project.read' },
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { partnerId }
    },
    async handle(input, ctx) {
      return (await t.projects.find({ partner_id: input.partnerId }, { orderBy: [['code', 'asc']] })).filter(await visibleProject(ctx, t)).map(toProject)
    },
  }
  const taskTime: QueryHandlerRegistration<{ taskId: string }, { hours: string }> = {
    query: GetTaskTime,
    access: { permission: 'project.task.read' },
    validate(input) {
      const r = new InputReader(input)
      const taskId = r.text('taskId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { taskId }
    },
    async handle(input, ctx) {
      const task = await t.tasks.findOne({ id: input.taskId })
      if (!task || !(await visibleTask(ctx, t))(task)) throw new NotFoundError(__('Görev bulunamadı.'))
      return { hours: hoursText(sumHours((await t.timesheets.find({ task_id: task.id })).map((r) => r.hours))) }
    },
  }
  return [byPartner, taskTime]
}
