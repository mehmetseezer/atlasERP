/** Uygunsuzluklar: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetNcrCustomFields, GetNcrTimeline, type NcrTimelineItem } from '../contracts/index.ts'
import type { NcrRow } from './rows.ts'

const READ = { permission: 'quality.ncr.read' } as const
const RESOURCE = 'quality.ncr'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'quality.create-ncr.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'quality.update-ncr.v1': ['Düzenlendi', 'ti ti-pencil'],
  'quality.review-ncr.v1': ['İncelemeye al', 'ti ti-arrow-right'],
  'quality.disposition-ncr.v1': ['Karar ver', 'ti ti-arrow-right'],
  'quality.close-ncr.v1': ['Kapat', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ subject: 'Konu', sourceType: 'Kaynak', sourceRef: 'Kaynak belge', typeId: 'Uygunsuzluk türü', severity: 'Önem', variantId: 'Ürün', lotNo: 'Lot no', qty: 'Miktar', supplierId: 'Tedarikçi', customerId: 'Müşteri', responsibleId: 'Sorumlu', capaId: 'DÖF', description: 'Açıklama', inspectionId: 'Muayene', warehouseId: 'Depo', held: 'Karantinada', serials: 'Seri numaraları', disposition: 'Karar', dispositionNote: 'Karar notu', cost: 'Maliyet', closedOn: 'Kapanış tarihi' })

export function ncrExtraQueryHandlers(table: ScopedTable<NcrRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Uygunsuzluk bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, NcrTimelineItem[]> = {
    query: GetNcrTimeline,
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
    query: GetNcrCustomFields,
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
