/** Kilometre taşları: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetMilestoneTimeline, type MilestoneTimelineItem } from '../contracts/index.ts'
import { visibleItem, type Viewer } from './access.ts'
import type { ProjectAppTables } from './rows.ts'

const READ = { permission: 'project.milestone.read' } as const
const RESOURCE = 'project.milestone'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'project.create-milestone.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'project.update-milestone.v1': ['Düzenlendi', 'ti ti-pencil'],
  'project.reach-milestone.v1': ['Ulaşıldı', 'ti ti-arrow-right'],
  'project.reopen-milestone.v1': ['Geri al', 'ti ti-arrow-right'],
  'project.invoice-milestone.v1': ['Faturala', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ projectId: 'Proje', name: 'Kilometre taşı', dueDate: 'Hedef tarih', amount: 'Faturalanacak tutar', taskId: 'Bağlı görev', reachedOn: 'Ulaşıldığı gün', invoiceId: 'Fatura', notes: 'Notlar' })

export function milestoneExtraQueryHandlers(t: ProjectAppTables) {
  async function assertReadable(id: string, ctx: Viewer) {
    const row = await t.milestones.findOne({ id })
    if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Kilometre taşı bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, MilestoneTimelineItem[]> = {
    query: GetMilestoneTimeline,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      await assertReadable(input.id, ctx)
      return (await ctx.activity.history(RESOURCE, input.id)).map((e) => {
        const base = { by: e.actorName, at: e.at }
        if (e.kind !== 'change')
          return { ...base, title: { comment: __('Yorum'), note: __('Not'), attachment: __('Dosya eklendi') }[e.kind], icon: 'ti ti-message', text: e.body ?? '' }
        const [title, icon] = ACTIONS[e.action ?? ''] ?? [__('Güncellendi'), 'ti ti-refresh']
        const changed = Object.keys(e.changes ?? {}).flatMap((name) => LABELS[name] ?? [])
        return { ...base, title, icon, text: changed.length ? __('Değişen: {changed}', { changed: changed.join(', ') }) : '' }
      })
    },
  }
  return [timeline]
}
