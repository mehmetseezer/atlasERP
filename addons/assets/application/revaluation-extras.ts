/** Yeniden değerlemeler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetRevaluationTimeline, type RevaluationTimelineItem } from '../contracts/index.ts'
import { type RevaluationRow } from './value-rows.ts'

const READ = { permission: 'assets.revaluation.read' } as const
const RESOURCE = 'assets.revaluation'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'assets.create-revaluation.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'assets.update-revaluation.v1': ['Düzenlendi', 'ti ti-pencil'],
  'assets.post-revaluation.v1': ['Kesinleştir', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ period: 'Dönem', rate: 'Yeniden değerleme oranı (%)', classId: 'Kıymet sınıfı', costIncrease: 'Bedel artışı (TL)', accumulatedIncrease: 'Birikmiş amortisman artışı (TL)', notes: 'Not' })

export function revaluationExtraQueryHandlers(table: ScopedTable<RevaluationRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Yeniden değerleme bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, RevaluationTimelineItem[]> = {
    query: GetRevaluationTimeline,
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
