/** Kontrol planları: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetPlanCustomFields, GetPlanTimeline, type PlanTimelineItem } from '../contracts/index.ts'
import type { PlanRow } from './rows.ts'

const READ = { permission: 'quality.plan.read' } as const
const RESOURCE = 'quality.plan'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'quality.create-plan.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'quality.update-plan.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ code: 'Kod', name: 'Ad', trigger: 'Kontrol noktası', productId: 'Ürün', categoryId: 'Ürün kategorisi', supplierId: 'Tedarikçi', workcenterId: 'İş merkezi', sampling: 'Örnekleme', sampleValue: 'Numune (adet ya da %)', aqlTableId: 'AQL tablosu', blocksShipment: 'Muayene geçmeden sevk edilemez', inspectorId: 'Kontrolcü', rejectNotifyId: 'Ret bildirimi alacak kişi', certificateNo: 'TSE belge no', notes: 'Talimat', active: 'Etkin' })

export function planExtraQueryHandlers(table: ScopedTable<PlanRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Kontrol planı bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, PlanTimelineItem[]> = {
    query: GetPlanTimeline,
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
    query: GetPlanCustomFields,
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
