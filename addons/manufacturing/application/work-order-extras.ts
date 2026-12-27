/** İş emirleri: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetWorkOrderCustomFields, GetWorkOrderTimeline, type WorkOrderTimelineItem } from '../contracts/index.ts'
import { type WorkOrderRow } from './work-order.ts'

const READ = { permission: 'manufacturing.work-order.read' } as const
const RESOURCE = 'manufacturing.work-order'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'manufacturing.create-work-order.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'manufacturing.update-work-order.v1': ['Düzenlendi', 'ti ti-pencil'],
  'manufacturing.release-work-order.v1': ['Serbest bırak', 'ti ti-arrow-right'],
  'manufacturing.start-work-order.v1': ['Üretime başla', 'ti ti-arrow-right'],
  'manufacturing.hold-work-order.v1': ['Beklet', 'ti ti-arrow-right'],
  'manufacturing.resume-work-order.v1': ['Devam et', 'ti ti-arrow-right'],
  'manufacturing.complete-work-order.v1': ['Tamamla', 'ti ti-arrow-right'],
  'manufacturing.cancel-work-order.v1': ['İptal et', 'ti ti-arrow-right'],
  'manufacturing.schedule-operation.v1': ['Operasyon planlandı', 'ti ti-calendar'],
  'manufacturing.start-operation.v1': ['Operasyon başlatıldı', 'ti ti-tool'],
  'manufacturing.pause-operation.v1': ['Operasyon duraklatıldı', 'ti ti-player-pause'],
  'manufacturing.finish-operation.v1': ['Operasyon bitti', 'ti ti-check'],
  'manufacturing.consume-work-order-materials.v1': ['Malzeme tüketildi', 'ti ti-package'],
  'manufacturing.report-production.v1': ['Üretim bildirildi', 'ti ti-clipboard-check'],
  'manufacturing.send-to-subcontractor.v1': ['Fasona gönderildi', 'ti ti-truck-delivery'],
  'manufacturing.receive-from-subcontractor.v1': ['Fasondan teslim alındı', 'ti ti-package'],
  'manufacturing.take-back-from-subcontractor.v1': ['Fasondaki malzeme geri alındı', 'ti ti-arrow-back-up'],
  'manufacturing.reserve-work-order-materials.v1': ['Eksik malzeme rezerve edildi', 'ti ti-refresh'],
})
const LABELS: Readonly<Record<string, string>> = translated({ variantId: 'Mamul', bomId: 'Reçete', routingId: 'Rota', qtyPlanned: 'Planlanan miktar', warehouseId: 'Depo', plannedStart: 'Planlanan başlangıç', plannedEnd: 'Termin', lotNo: 'Mamul lotu', source: 'Kaynak', sourceId: 'Kaynak kayıt', sourceLineId: 'Kaynak satır', sourceNo: 'Sipariş no', qtyProduced: 'Üretilen', qtyScrapped: 'Fire', actualStart: 'Gerçekleşen başlangıç', actualEnd: 'Gerçekleşen bitiş', notes: 'Notlar' })

export function workOrderExtraQueryHandlers(table: ScopedTable<WorkOrderRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('İş emri bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, WorkOrderTimelineItem[]> = {
    query: GetWorkOrderTimeline,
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
  const custom: QueryHandlerRegistration<{ id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }> = {
    query: GetWorkOrderCustomFields,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { pattern: ID })
      r.done()
      return id ? { id } : {}
    },
    async handle(input, ctx) {
      const definitions = await ctx.customFields.definitions(RESOURCE)
      if (!input.id) return { definitions, values: {} }
      await assertReadable(input.id, ctx)
      return { definitions, values: await ctx.customFields.values(RESOURCE, input.id) }
    },
  }
  return [timeline, custom]
}
