/** Planı başka projeden kopyalama: benzer iş ikinci kez yapılırken görevler, sıraları ve teslimler yeniden yazılmaz. */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration } from '@atlas/sdk'
import { CopyProjectPlan, MilestoneMachine } from '../contracts/index.ts'
import { addDays } from '../domain/time.ts'
import { visibleProject, worksOn } from './access.ts'
import type { ProjectAppTables, TaskRow } from './rows.ts'
import { TaskSequence } from './task.ts'
import { statusesOf } from './task-rules.ts'
import { isClosed } from './time.ts'

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** Üst görev alt görevinden önce yazılır (tablo kendine bağlıdır). */
function parentsFirst(tasks: readonly TaskRow[]): TaskRow[] {
  const byParent = Map.groupBy(tasks, (x) => x.parent_id)
  const walk = (id: string | null): TaskRow[] => (byParent.get(id) ?? []).flatMap((x) => [x, ...walk(x.id)])
  return walk(null)
}

export function planCopyCommandHandlers(t: ProjectAppTables) {
  const copy: CommandHandlerRegistration<{ fromProjectId: string; toProjectId: string; team?: boolean }, { tasks: number; milestones: number; members: number }> = {
    command: CopyProjectPlan,
    access: { permission: 'project.task.create' },
    validate(input) {
      const r = new InputReader(input)
      const fromProjectId = r.text('fromProjectId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
      const toProjectId = r.text('toProjectId', { required: true, pattern: ID }) ?? ''
      const team = r.bool('team') ?? false
      if (fromProjectId && fromProjectId === toProjectId) r.issues.push({ path: 'fromProjectId', message: __('proje kendisinden kopyalanamaz') })
      r.done()
      return { fromProjectId, toProjectId, team }
    },
    async handle(input, ctx) {
      const visible = await visibleProject(ctx, t)
      const to = await t.projects.lockForUpdate({ id: input.toProjectId })
      if (!to || !visible(to)) throw new NotFoundError(__('Proje bulunamadı.'))
      const from = await t.projects.findOne({ id: input.fromProjectId })
      if (!from || !visible(from)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'fromProjectId', message: __('kayıt bulunamadı') }])
      if (isClosed(to)) throw new ValidationError(__('Kapalı projenin planı değiştirilemez.'), [])
      if (await t.tasks.findOne({ project_id: to.id })) throw new ValidationError(__('Projenin görevleri var; plan yalnızca boş projeye kopyalanır.'), [])
      const source = parentsFirst(await t.tasks.find({ project_id: from.id }, { orderBy: [['created_at', 'asc']] }))
      if (!source.length) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'fromProjectId', message: __('bu projede kopyalanacak görev yok') }])
      const [first] = await statusesOf(t, to.id)
      if (!first) throw new ValidationError(__('Önce Görev durumları ekranından durum ekleyin.'), [])

      const now = ctx.now().toISOString()
      const stamp = { version: 1, created_at: now, updated_at: now }
      // İki projenin de başlangıcı yoksa tarih taşınmaz: eski tarihler yeni projede anlamsızdır.
      const by = from.start_date && to.start_date ? days(from.start_date, to.start_date) : null
      const moved = (date: string | null) => (date && by !== null ? addDays(date, by) : null)

      let members = 0
      if (input.team && (await ctx.can('project.member.create'))) {
        const seesCost = await ctx.can('project.cost.read')
        for (const m of await t.members.find({ project_id: from.id }, { orderBy: [['created_at', 'asc']] })) {
          if (await t.members.findOne({ project_id: to.id, user_id: m.user_id })) continue
          // Ücretler para birimi aynıysa taşınır.
          const priced = from.currency_code === to.currency_code
          const id = ctx.newId()
          await t.members.insert({ id, company_id: to.company_id, project_id: to.id, user_id: m.user_id, role: m.role, bill_rate: priced ? m.bill_rate : null, cost_rate: priced && seesCost ? m.cost_rate : null, ...stamp })
          ctx.audit.resource('project.member', id)
          members++
        }
      }

      const ids = new Map<string, string>()
      for (const x of source) {
        const id = ctx.newId()
        ids.set(x.id, id)
        await t.tasks.insert({
          ...x,
          id,
          number: await ctx.sequences.next(TaskSequence.code),
          project_id: to.id,
          parent_id: x.parent_id ? ids.get(x.parent_id)! : null,
          status_id: first.id,
          assignee_id: x.assignee_id && (await worksOn(t, to, x.assignee_id)) ? x.assignee_id : null,
          planned_start: moved(x.planned_start),
          planned_end: moved(x.planned_end),
          ...stamp,
        })
        ctx.audit.resource('project.task', id)
      }
      for (const l of await t.taskLinks.find({ project_id: from.id })) {
        const id = ctx.newId()
        await t.taskLinks.insert({ ...l, id, project_id: to.id, from_task_id: ids.get(l.from_task_id)!, to_task_id: ids.get(l.to_task_id)!, ...stamp })
        ctx.audit.resource('project.task-link', id)
      }
      let milestones = 0
      if (await ctx.can('project.milestone.create'))
        for (const m of await t.milestones.find({ project_id: from.id }, { orderBy: [['created_at', 'asc']] })) {
          const id = ctx.newId()
          // Tutar sözleşmeye özeldir, kopyalanmaz.
          await t.milestones.insert({ ...m, id, project_id: to.id, due_date: moved(m.due_date), amount: null, task_id: m.task_id ? ids.get(m.task_id)! : null, reached_on: null, invoice_id: '', status: MilestoneMachine.initial, ...stamp })
          ctx.audit.resource('project.milestone', id)
          milestones++
        }
      return { tasks: source.length, milestones, members }
    },
  }
  return [copy]
}
