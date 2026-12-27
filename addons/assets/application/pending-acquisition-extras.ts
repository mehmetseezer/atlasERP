/** Bekleyen edinimler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetPendingAcquisitionTimeline, type PendingAcquisitionTimelineItem } from '../contracts/index.ts'
import { type PendingAcquisitionRow } from './pending-acquisition.ts'

const READ = { permission: 'assets.pending-acquisition.read' } as const
const RESOURCE = 'assets.pending-acquisition'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'assets.create-pending-acquisition.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'assets.update-pending-acquisition.v1': ['Düzenlendi', 'ti ti-pencil'],
  'assets.card-pending-acquisition.v1': ['Karta dönüştür', 'ti ti-arrow-right'],
  'assets.ignore-pending-acquisition.v1': ['Yok say', 'ti ti-arrow-right'],
  'assets.restore-pending-acquisition.v1': ['Geri al', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ invoiceNo: 'Fatura no', invoiceDate: 'Fatura tarihi', vendorBillId: 'Alış faturası', invoiceLineId: 'Fatura satırı', description: 'Açıklama', qty: 'Miktar', amount: 'Tutar (TL)', assetId: 'Sabit kıymet' })

export function pendingAcquisitionExtraQueryHandlers(table: ScopedTable<PendingAcquisitionRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Bekleyen edinim bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, PendingAcquisitionTimelineItem[]> = {
    query: GetPendingAcquisitionTimeline,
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
