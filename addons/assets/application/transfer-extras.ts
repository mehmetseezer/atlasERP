/** Kıymet transferleri: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetTransferTimeline, type TransferTimelineItem } from '../contracts/index.ts'
import { type TransferRow } from './transfer.ts'

const READ = { permission: 'assets.transfer.read' } as const
const RESOURCE = 'assets.transfer'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'assets.create-transfer.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'assets.update-transfer.v1': ['Düzenlendi', 'ti ti-pencil'],
  'assets.complete-transfer.v1': ['Transfer et', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ happenedOn: 'Tarih', locationId: 'Yeni yer', custodianUserId: 'Yeni sorumlu', costCenter: 'Yeni masraf merkezi kodu', notes: 'Gerekçe' })

export function transferExtraQueryHandlers(table: ScopedTable<TransferRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Kıymet transferi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, TransferTimelineItem[]> = {
    query: GetTransferTimeline,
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
