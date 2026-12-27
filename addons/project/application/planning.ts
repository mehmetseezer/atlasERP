/** Zaman çizelgesi (Modül Kitapçığı project, bağımlılık kuralı): görev planı, öncül ihlalleri ve planın kaydırılması. */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetProjectPlan, ShiftProjectPlan, type MilestoneStatus, type ProjectPlanDto } from '../contracts/index.ts'
import { usedPercent } from '../domain/billing.ts'
import { isLate, shiftPlan, type Link, type Planned } from '../domain/schedule.ts'
import { hours, sumHours } from '../domain/time.ts'
import { visibleItem, visibleProject, type Viewer } from './access.ts'
import type { ProjectAppTables, ProjectRow, TaskLinkRow, TaskRow } from './rows.ts'
import { taskChanges } from './task.ts'
import { isClosed } from './time.ts'

const planned = (r: TaskRow): Planned => ({ id: r.id, start: r.planned_start, end: r.planned_end })
const link = (r: TaskLinkRow): Link => ({ from: r.from_task_id, to: r.to_task_id, lagDays: r.lag_days })

function readProject(input: unknown): { projectId: string } {
  const r = new InputReader(input)
  const projectId = r.text('projectId', { required: true, pattern: ID }) ?? ''
  r.done()
  return { projectId }
}

async function load(t: ProjectAppTables, ctx: Viewer, projectId: string) {
  const project: ProjectRow | null | undefined = await t.projects.findOne({ id: projectId })
  if (!project || !(await visibleProject(ctx, t))(project)) throw new NotFoundError(__('Proje bulunamadı.'))
  const tasks = await t.tasks.find({ project_id: projectId }, { orderBy: [['planned_start', 'asc'], ['created_at', 'asc']] })
  const links = await t.taskLinks.find({ project_id: projectId })
  const doneStatuses = new Set((await t.taskStatuses.find({ is_done: 1 })).map((s) => s.id))
  return { project, tasks, links, done: new Set(tasks.filter((x) => doneStatuses.has(x.status_id ?? '')).map((x) => x.id)) }
}

export function planningQueryHandlers(t: ProjectAppTables) {
  const plan: QueryHandlerRegistration<{ projectId: string }, ProjectPlanDto> = {
    query: GetProjectPlan,
    access: { permission: 'project.task.read' },
    validate: readProject,
    async handle({ projectId }, ctx) {
      const { tasks, links, done } = await load(t, ctx, projectId)
      const byId = new Map(tasks.map((x) => [x.id, x]))
      const spent = Map.groupBy(await t.timesheets.find({ project_id: projectId }), (r) => r.task_id ?? '')
      const milestones = (await ctx.can('project.milestone.read'))
        ? (await t.milestones.find({ project_id: projectId }, { orderBy: [['due_date', 'asc']] })).filter(await visibleItem(ctx, t))
        : []
      const progress = (x: TaskRow) => {
        if (done.has(x.id)) return 100
        const used = usedPercent(sumHours((spent.get(x.id) ?? []).map((r) => r.hours)).value, x.estimate_hours ? hours(x.estimate_hours).value : 0)
        return Math.min(used ?? 0, 99)
      }
      return {
        projectId,
        tasks: tasks.map((x) => ({
          id: x.id,
          number: x.number,
          name: x.name,
          start: x.planned_start,
          end: x.planned_end,
          done: done.has(x.id),
          assigneeId: x.assignee_id,
          progressPercent: progress(x),
          conflicts: done.has(x.id) ? [] : links.filter((l) => l.to_task_id === x.id && isLate(link(l), planned(byId.get(l.from_task_id)!), planned(x))).map((l) => byId.get(l.from_task_id)!.number),
        })),
        links: links.map((l) => ({ id: l.id, fromTaskId: l.from_task_id, toTaskId: l.to_task_id, lagDays: l.lag_days })),
        milestones: milestones.map((m) => ({ id: m.id, name: m.name, dueDate: m.due_date, status: m.status as MilestoneStatus })),
      }
    },
  }
  return [plan]
}

export function planningCommandHandlers(t: ProjectAppTables) {
  const shift: CommandHandlerRegistration<{ projectId: string }, { moved: number }> = {
    command: ShiftProjectPlan,
    access: { permission: 'project.task.update' },
    validate: readProject,
    async handle({ projectId }, ctx) {
      const { project, tasks, links, done } = await load(t, ctx, projectId)
      if (isClosed(project)) throw new ValidationError(__('Kapalı projenin planı değiştirilemez.'), [])
      const moved = shiftPlan(tasks.map(planned), links.map(link), done)
      for (const next of moved) {
        const before = tasks.find((x) => x.id === next.id)!
        const patch = { planned_start: next.start, planned_end: next.end, updated_at: ctx.now().toISOString() }
        const version = await t.tasks.updateVersioned({ id: before.id }, before.version, patch)
        ctx.audit.resource('project.task', before.id, taskChanges(before, { ...before, ...patch, version }))
      }
      return { moved: moved.length }
    },
  }
  return [shift]
}
