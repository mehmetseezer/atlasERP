/** Muayeneler: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetInspectionCustomFields, GetInspectionTimeline, type InspectionTimelineItem } from '../contracts/index.ts'
import type { InspectionRow } from './rows.ts'

const READ = { permission: 'quality.inspection.read' } as const
const RESOURCE = 'quality.inspection'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'quality.create-inspection.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'quality.update-inspection.v1': ['Düzenlendi', 'ti ti-pencil'],
  'quality.start-inspection.v1': ['Başlat', 'ti ti-arrow-right'],
  'quality.accept-inspection.v1': ['Kabul et', 'ti ti-arrow-right'],
  'quality.deviate-inspection.v1': ['Şartlı kabul et', 'ti ti-arrow-right'],
  'quality.reject-inspection.v1': ['Reddet', 'ti ti-arrow-right'],
  'quality.cancel-inspection.v1': ['İptal et', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ planId: 'Kontrol planı', variantId: 'Ürün', lotNo: 'Lot no', qtyReceived: 'Parti miktarı', supplierId: 'Tedarikçi', warehouseId: 'Depo', inspectorId: 'Kontrolcü', notes: 'Not', trigger: 'Kontrol noktası', sourceType: 'Kaynak türü', sourceId: 'Kaynak kayıt', sourceNo: 'Kaynak belge', blocksShipment: 'Sevkiyatı bekletir', held: 'Karantinada', serials: 'Seri numaraları', sampleSize: 'Numune', acceptNumber: 'Kabul sayısı', qtyAccepted: 'Kabul edilen', qtyRejected: 'Reddedilen', rejectedSerials: 'Reddedilen seri numaraları', decidedOn: 'Karar tarihi', decisionNote: 'Karar notu' })

export function inspectionExtraQueryHandlers(table: ScopedTable<InspectionRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Muayene bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, InspectionTimelineItem[]> = {
    query: GetInspectionTimeline,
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
    query: GetInspectionCustomFields,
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
