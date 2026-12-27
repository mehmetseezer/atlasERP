/** Ürün reçeteleri: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetBomCustomFields, GetBomTimeline, type BomTimelineItem } from '../contracts/index.ts'
import { type BomRow } from './bom.ts'

const READ = { permission: 'manufacturing.bom.read' } as const
const RESOURCE = 'manufacturing.bom'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'manufacturing.create-bom.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'manufacturing.update-bom.v1': ['Düzenlendi', 'ti ti-pencil'],
  'manufacturing.activate-bom.v1': ['Kullanıma al', 'ti ti-arrow-right'],
  'manufacturing.revise-bom.v1': ['Düzenlemeye aç', 'ti ti-arrow-right'],
  'manufacturing.archive-bom.v1': ['Arşivle', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ code: 'Reçete kodu', variantId: 'Mamul', revision: 'Sürüm', kind: 'Tür', qty: 'Üretilen miktar', routingId: 'Rota', validFrom: 'Geçerlilik başlangıcı', validTo: 'Geçerlilik bitişi', isDefault: 'Varsayılan reçete', notes: 'Notlar' })

export function bomExtraQueryHandlers(table: ScopedTable<BomRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Ürün reçetesi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, BomTimelineItem[]> = {
    query: GetBomTimeline,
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
    query: GetBomCustomFields,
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
