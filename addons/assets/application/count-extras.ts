/** Kıymet sayımları: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetCountTimeline, type CountTimelineItem } from '../contracts/index.ts'
import { type CountRow } from './value-rows.ts'

const READ = { permission: 'assets.count.read' } as const
const RESOURCE = 'assets.count'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'assets.create-count.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'assets.update-count.v1': ['Düzenlendi', 'ti ti-pencil'],
  'assets.start-count.v1': ['Sayımı başlat', 'ti ti-arrow-right'],
  'assets.complete-count.v1': ['Sayımı bitir', 'ti ti-arrow-right'],
  'assets.cancel-count.v1': ['İptal et', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ countedOn: 'Sayım tarihi', locationId: 'Yer', counterUserId: 'Sayan', notes: 'Not' })

export function countExtraQueryHandlers(table: ScopedTable<CountRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Kıymet sayımı bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, CountTimelineItem[]> = {
    query: GetCountTimeline,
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
