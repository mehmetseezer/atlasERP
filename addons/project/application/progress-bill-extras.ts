/** Hakedişler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetProgressBillTimeline, type ProgressBillTimelineItem } from '../contracts/index.ts'
import { visibleItem, type Viewer } from './access.ts'
import type { ProjectAppTables } from './rows.ts'

const READ = { permission: 'project.progress-bill.read' } as const
const RESOURCE = 'project.progress-bill'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'project.create-progress-bill.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'project.update-progress-bill.v1': ['Düzenlendi', 'ti ti-pencil'],
  'project.approve-progress-bill.v1': ['Onayla', 'ti ti-arrow-right'],
  'project.reopen-progress-bill.v1': ['Taslağa al', 'ti ti-arrow-right'],
  'project.invoice-progress-bill.v1': ['Faturala', 'ti ti-arrow-right'],
  'project.apply-progress-bill-event.v1': ['Olayla güncellendi', 'ti ti-activity'],
  'project.apply-progress-bill-approval.v1': ['Onay sonucu işlendi', 'ti ti-circle-check'],
})
const LABELS: Readonly<Record<string, string>> = translated({ projectId: 'Proje', periodEnd: 'Dönem sonu', progressPercent: 'Kümülatif ilerleme (%)', contractAmount: 'Sözleşme bedeli', cumulativeAmount: 'Kümülatif tutar', previousAmount: 'Önceki hakedişler', thisAmount: 'Bu dönem tutarı', invoiceId: 'Fatura', notes: 'Notlar' })

export function progressBillExtraQueryHandlers(t: ProjectAppTables) {
  async function assertReadable(id: string, ctx: Viewer) {
    const row = await t.progressBills.findOne({ id })
    if (!row || !(await visibleItem(ctx, t))(row)) throw new NotFoundError(__('Hakediş bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ProgressBillTimelineItem[]> = {
    query: GetProgressBillTimeline,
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
