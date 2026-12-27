/** Değer artışları: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetImprovementTimeline, type ImprovementTimelineItem } from '../contracts/index.ts'
import { type ImprovementRow } from './improvement.ts'

const READ = { permission: 'assets.improvement.read' } as const
const RESOURCE = 'assets.improvement'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'assets.create-improvement.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'assets.update-improvement.v1': ['Düzenlendi', 'ti ti-pencil'],
  'assets.complete-improvement.v1': ['Değere ekle', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ assetId: 'Sabit kıymet', happenedOn: 'Tarih', amount: 'Tutar (KDV hariç, TL)', extraLifeMonths: 'Ömre eklenen ay', description: 'Açıklama', vendorBillId: 'Alış faturası', notes: 'Not' })

export function improvementExtraQueryHandlers(table: ScopedTable<ImprovementRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Değer artışı bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ImprovementTimelineItem[]> = {
    query: GetImprovementTimeline,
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
