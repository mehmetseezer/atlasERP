/** Seferler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetTripTimeline, type TripTimelineItem } from '../contracts/index.ts'
import { type TripRow } from './trip.ts'

const READ = { permission: 'logistics.trip.read' } as const
const RESOURCE = 'logistics.trip'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'logistics.create-trip.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'logistics.update-trip.v1': ['Düzenlendi', 'ti ti-pencil'],
  'logistics.depart-trip.v1': ['Yola çıkar', 'ti ti-arrow-right'],
  'logistics.complete-trip.v1': ['Seferi tamamla', 'ti ti-arrow-right'],
  'logistics.link-trip-bill.v1': ['Nakliyeci faturası bağlandı', 'ti ti-file-invoice'],
  'logistics.unlink-trip-bill.v1': ['Nakliyeci faturası ayrıldı', 'ti ti-file-invoice'],
  'logistics.record-trip-invoice.v1': ['Nakliyeci faturası kesinleşti', 'ti ti-file-invoice'],
  'logistics.reverse-invoice.v1': ['Nakliyeci faturası kaldırıldı', 'ti ti-file-invoice'],
  'logistics.give-trip-advance.v1': ['Avans verildi', 'ti ti-cash'],
  'logistics.withdraw-trip-advance.v1': ['Avans geri çekildi', 'ti ti-cash'],
  'logistics.cancel-trip.v1': ['İptal et', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ source: 'Araç', vehicleId: 'Aracımız', driverId: 'Sürücümüz', carrierId: 'Nakliyeci', purchaseAmount: 'Nakliyeciyle anlaşılan (KDV hariç, TL)', carrierVehicleId: 'Dış araç', carrierDriverId: 'Dış şoför', departsOn: 'Çıkış günü', returnsOn: 'Tahmini bitiş', managerId: 'Sorumlu', plate: 'Plaka', revenue: 'Satış (TL)', cost: 'Maliyet (TL)', profit: 'Kâr (TL)', departedOn: 'Yola çıktı', completedOn: 'Tamamlandı', billId: 'Nakliyeci faturası', billedAmount: 'Faturalanan (TL)', token: 'Şoför bağlantısı', cancelReason: 'İptal nedeni', notes: 'Notlar', amountTotal: 'Giderler' })

export function tripExtraQueryHandlers(table: ScopedTable<TripRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Sefer bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, TripTimelineItem[]> = {
    query: GetTripTimeline,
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
