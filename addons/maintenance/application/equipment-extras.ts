/** Ekipmanlar: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetEquipmentCustomFields, GetEquipmentTimeline, type EquipmentTimelineItem } from '../contracts/index.ts'
import type { EquipmentRow } from './rows.ts'

const READ = { permission: 'maintenance.equipment.read' } as const
const RESOURCE = 'maintenance.equipment'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'maintenance.create-equipment.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'maintenance.update-equipment.v1': ['Düzenlendi', 'ti ti-pencil'],
  'maintenance.down-equipment.v1': ['Arızalı işaretle', 'ti ti-arrow-right'],
  'maintenance.maintain-equipment.v1': ['Bakıma al', 'ti ti-arrow-right'],
  'maintenance.up-equipment.v1': ['Yeniden çalıştır', 'ti ti-arrow-right'],
  'maintenance.retire-equipment.v1': ['Kullanımdan kaldır', 'ti ti-arrow-right'],
  'maintenance.restore-equipment.v1': ['Yeniden devreye al', 'ti ti-arrow-right'],
  'maintenance.accept-request.v1': ['Arıza bildirimi kabul edildi', 'ti ti-alert-triangle'],
  'maintenance.start-work-order.v1': ['Bakım iş emri başladı', 'ti ti-player-play'],
  'maintenance.complete-work-order.v1': ['Bakım iş emri tamamlandı', 'ti ti-circle-check'],
  'maintenance.cancel-work-order.v1': ['Bakım iş emri iptal edildi', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ code: 'Kod', name: 'Ad', typeId: 'Tür', parentId: 'Üst ekipman', location: 'Yer', criticality: 'Kritiklik', teamId: 'Sorumlu ekip', workcenterId: 'İş merkezi', assetId: 'Sabit kıymet', manufacturer: 'Üretici', model: 'Model', serialNo: 'Seri no', commissionedOn: 'Devreye alma', warrantyUntil: 'Garanti bitişi', downReason: 'Duruş nedeni', notes: 'Notlar' })

export function equipmentExtraQueryHandlers(table: ScopedTable<EquipmentRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Ekipman bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, EquipmentTimelineItem[]> = {
    query: GetEquipmentTimeline,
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
    query: GetEquipmentCustomFields,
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
