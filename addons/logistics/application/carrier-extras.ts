/** Nakliyeciler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetCarrierTimeline, type CarrierTimelineItem } from '../contracts/index.ts'
import { type CarrierRow } from './carrier.ts'

const READ = { permission: 'logistics.carrier.read' } as const
const RESOURCE = 'logistics.carrier'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'logistics.create-carrier.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'logistics.update-carrier.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ partnerId: 'Cari', name: 'Ad', kind: 'Tür', licence: 'Yetki belgesi', licenceNo: 'Yetki belgesi no', contactName: 'Aranacak kişi', phone: 'Telefon', regions: 'Çalıştığı bölgeler', active: 'Etkin', notes: 'Notlar' })

export function carrierExtraQueryHandlers(table: ScopedTable<CarrierRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Nakliyeci bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, CarrierTimelineItem[]> = {
    query: GetCarrierTimeline,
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
