/** Elden çıkarmalar: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetDisposalTimeline, type DisposalTimelineItem } from '../contracts/index.ts'
import { type DisposalRow } from './disposal.ts'

const READ = { permission: 'assets.disposal.read' } as const
const RESOURCE = 'assets.disposal'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'assets.create-disposal.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'assets.update-disposal.v1': ['Düzenlendi', 'ti ti-pencil'],
  'assets.complete-disposal.v1': ['Elden çıkar', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ assetId: 'Sabit kıymet', kind: 'Tür', disposedOn: 'Tarih', saleAmount: 'Satış bedeli (KDV hariç, TL)', buyerId: 'Alıcı', saleTaxId: 'Satış vergisi', invoiceId: 'Satış faturası', cost: 'Edinim bedeli (TL)', accumulated: 'Birikmiş amortisman (TL)', notes: 'Not' })

export function disposalExtraQueryHandlers(table: ScopedTable<DisposalRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Elden çıkarma bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, DisposalTimelineItem[]> = {
    query: GetDisposalTimeline,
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
