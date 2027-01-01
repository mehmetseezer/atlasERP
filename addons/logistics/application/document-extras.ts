/** Belgeler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetDocumentTimeline, type DocumentTimelineItem } from '../contracts/index.ts'
import { type DocumentRow } from './document.ts'

const READ = { permission: 'logistics.document.read' } as const
const RESOURCE = 'logistics.document'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'logistics.create-document.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'logistics.update-document.v1': ['Düzenlendi', 'ti ti-pencil'],
  'logistics.replace-document.v1': ['Yenilendi işaretle', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ owner: 'Kime ait', carrierId: 'Nakliyeci', carrierVehicleId: 'Dış araç', carrierDriverId: 'Dış şoför', vehicleId: 'Kendi aracımız', driverId: 'Kendi sürücümüz', type: 'Belge', title: 'Açıklama', documentNo: 'Belge no', validFrom: 'Başlangıç', validTo: 'Geçerlilik bitişi', responsibleId: 'Takip eden', notes: 'Notlar' })

export function documentExtraQueryHandlers(table: ScopedTable<DocumentRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Belge bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, DocumentTimelineItem[]> = {
    query: GetDocumentTimeline,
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
