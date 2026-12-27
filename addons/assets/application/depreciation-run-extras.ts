/** Amortisman çalıştırmaları: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetDepreciationRunTimeline, type DepreciationRunTimelineItem } from '../contracts/index.ts'
import { type DepreciationRunRow } from './depreciation-run.ts'

const READ = { permission: 'assets.depreciation-run.read' } as const
const RESOURCE = 'assets.depreciation-run'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'assets.create-depreciation-run.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'assets.update-depreciation-run.v1': ['Düzenlendi', 'ti ti-pencil'],
  'assets.post-depreciation-run.v1': ['Kesinleştir', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ period: 'Dönem (YYYY-AA)', total: 'Toplam (TL)', notes: 'Not' })

export function depreciationRunExtraQueryHandlers(table: ScopedTable<DepreciationRunRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Amortisman çalıştırması bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, DepreciationRunTimelineItem[]> = {
    query: GetDepreciationRunTimeline,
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
