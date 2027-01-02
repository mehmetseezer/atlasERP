/** Taşıma işleri: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetOrderTimeline, type OrderTimelineItem } from '../contracts/index.ts'
import { type OrderRow } from './order.ts'

const READ = { permission: 'logistics.order.read' } as const
const RESOURCE = 'logistics.order'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'logistics.create-order.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'logistics.update-order.v1': ['Düzenlendi', 'ti ti-pencil'],
  'logistics.plan-order.v1': ['Araç ata', 'ti ti-arrow-right'],
  'logistics.release-order.v1': ['Araçtan çıkar', 'ti ti-arrow-right'],
  'logistics.load-order.v1': ['Yüklendi', 'ti ti-arrow-right'],
  'logistics.deliver-order.v1': ['Teslim edildi', 'ti ti-arrow-right'],
  'logistics.invoice-order.v1': ['Faturala', 'ti ti-arrow-right'],
  'logistics.uninvoice-order.v1': ['Faturası iptal edildi', 'ti ti-arrow-right'],
  'logistics.split-order.v1': ['Ayaklara bölündü', 'ti ti-arrow-right'],
  'logistics.merge-order.v1': ['Ayaklar kaldırıldı', 'ti ti-arrow-right'],
  'logistics.deliver-stop.v1': ['Durak tamamlandı', 'ti ti-arrow-right'],
  'logistics.save-order-charges.v1': ['Ek ücretler değişti', 'ti ti-cash'],
  'logistics.charge-storage.v1': ['Depoda bekleme ücreti hesaplandı', 'ti ti-cash'],
  'logistics.invoice-orders.v1': ['Faturala', 'ti ti-arrow-right'],
  'logistics.open-order-tracking.v1': ['Takip bağlantısı açıldı', 'ti ti-link'],
  'logistics.close-order-tracking.v1': ['Takip bağlantısı kapatıldı', 'ti ti-link-off'],
  'logistics.cancel-order.v1': ['İptal et', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ customerId: 'Müşteri', customerRef: 'Müşterinin referansı', saleAmount: 'Müşteriye satış (KDV hariç, TL)', charges: 'Ek ücretler', chargesTotal: 'Ek ücretler (TL)', ownerId: 'Sorumlu', loadPlace: 'Yükleme yeri', loadAddress: 'Adres', loadOn: 'Yükleme günü', loadTime: 'Saat', loadContact: 'Yetkili ve telefon', stops: 'Ara duraklar', unloadPlace: 'Teslim yeri', unloadAddress: 'Adres', unloadOn: 'Teslim günü', unloadTime: 'Saat', receiver: 'Alıcı', receiverPhone: 'Alıcı telefonu', loadType: 'Yükleme şekli', cargo: 'Yük', weightKg: 'Ağırlık (kg)', pallets: 'Palet ya da kap', body: 'İstenen araç', box: 'Kasa', unNo: 'Tehlikeli madde UN no', hasLegs: 'Ayaklar', deliveryResult: 'Teslim sonucu', deliveryNote: 'Teslim açıklaması', tripId: 'Sefer', cost: 'Maliyet payı (TL)', profit: 'Kâr (TL)', deliveredOn: 'Teslim edildi', deliveredTo: 'Teslim alan', podOn: 'İmzalı irsaliye', invoiceId: 'Müşteri faturası', cancelReason: 'İptal nedeni', notes: 'Notlar' })

export function orderExtraQueryHandlers(table: ScopedTable<OrderRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, OrderTimelineItem[]> = {
    query: GetOrderTimeline,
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
