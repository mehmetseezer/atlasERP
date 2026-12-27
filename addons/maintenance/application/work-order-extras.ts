/** Bakım iş emirleri: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetWorkOrderCustomFields, GetWorkOrderTimeline, type WorkOrderTimelineItem } from '../contracts/index.ts'
import { visibleWorkOrder } from './access.ts'
import type { MaintenanceTables } from './tables.ts'

const READ = { permission: 'maintenance.work-order.read' } as const
const RESOURCE = 'maintenance.work-order'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'maintenance.create-work-order.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'maintenance.update-work-order.v1': ['Düzenlendi', 'ti ti-pencil'],
  'maintenance.schedule-work-order.v1': ['Planla', 'ti ti-arrow-right'],
  'maintenance.start-work-order.v1': ['Başlat', 'ti ti-arrow-right'],
  'maintenance.wait-work-order.v1': ['Parça bekle', 'ti ti-arrow-right'],
  'maintenance.resume-work-order.v1': ['Devam et', 'ti ti-arrow-right'],
  'maintenance.complete-work-order.v1': ['Tamamla', 'ti ti-arrow-right'],
  'maintenance.verify-work-order.v1': ['Doğrula', 'ti ti-arrow-right'],
  'maintenance.cancel-work-order.v1': ['İptal et', 'ti ti-arrow-right'],
  'maintenance.save-work-order-checks.v1': ['Kontrol listesi dolduruldu', 'ti ti-checklist'],
  'maintenance.add-work-order-part.v1': ['Parça eklendi', 'ti ti-package'],
  'maintenance.remove-work-order-part.v1': ['Parça satırı silindi', 'ti ti-trash'],
  'maintenance.issue-work-order-part.v1': ['Parça kullanıldı', 'ti ti-package'],
  'maintenance.return-work-order-part.v1': ['Parça iade edildi', 'ti ti-arrow-back-up'],
  'maintenance.add-work-order-labor.v1': ['İşçilik eklendi', 'ti ti-clock'],
  'maintenance.remove-work-order-labor.v1': ['İşçilik silindi', 'ti ti-trash'],
  'maintenance.create-follow-up-work-order.v1': ['Bulgular için iş emri açıldı', 'ti ti-alert-triangle'],
  'maintenance.run-plans.v1': ['Bakım planından açıldı', 'ti ti-calendar-time'],
  'maintenance.accept-request.v1': ['Arıza bildiriminden açıldı', 'ti ti-alert-triangle'],
  'maintenance.create-meter-reading.v1': ['Sayaç eşiği aşıldı, plandan açıldı', 'ti ti-gauge'],
})
const LABELS: Readonly<Record<string, string>> = translated({ subject: 'Konu', equipmentId: 'Ekipman', type: 'Tür', priority: 'Öncelik', failureCodeId: 'Arıza kodu', teamId: 'Ekip', technicianId: 'Teknisyen', plannedStart: 'Planlanan başlangıç', plannedEnd: 'Planlanan bitiş', estimatedMinutes: 'Tahmini süre (dk)', checklistId: 'Kontrol listesi', stopsEquipment: 'Ekipman durur', description: 'Yapılacak iş', planId: 'Bakım planı', dueOn: 'Hedef tarih', sourceId: 'Kaynak iş emri', actualStart: 'Gerçekleşen başlangıç', actualEnd: 'Gerçekleşen bitiş', downtimeMinutes: 'Duruş (dk)', laborMinutes: 'İşçilik (dk)', laborCost: 'İşçilik maliyeti', partsCost: 'Parça maliyeti', rootCause: 'Kök neden', resolution: 'Yapılan iş' })

export function workOrderExtraQueryHandlers(t: MaintenanceTables) {
  const table = t.workOrders
  async function assertReadable(id: string, ctx: Parameters<typeof visibleWorkOrder>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleWorkOrder(ctx, t))(row)) throw new NotFoundError(__('Bakım iş emri bulunamadı.'))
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
