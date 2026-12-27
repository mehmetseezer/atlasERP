/** Sabit kıymetler: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetAssetCustomFields, GetAssetTimeline, type AssetTimelineItem } from '../contracts/index.ts'
import { type AssetRow } from './asset.ts'

const READ = { permission: 'assets.asset.read' } as const
const RESOURCE = 'assets.asset'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'assets.create-asset.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'assets.update-asset.v1': ['Düzenlendi', 'ti ti-pencil'],
  'assets.commission-asset.v1': ['Kullanıma al', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ code: 'Kod', name: 'Ad', classId: 'Sınıf', acquisitionDate: 'Edinim tarihi', inServiceDate: 'Kullanıma alma tarihi', acquisitionCost: 'Edinim bedeli (TL)', salvageValue: 'Hurda değeri (TL)', costAdjustment: 'Değer artışı ve yeniden değerleme (TL)', accumulatedAdjustment: 'Birikmiş amortismanın yeniden değerlemesi (TL)', usefulLifeMonths: 'Faydalı ömür (ay)', method: 'Amortisman yöntemi', isPassengerCar: 'Binek otomobil', prorata: 'Kıst amortisman', locationId: 'Yer', custodianUserId: 'Sorumlu', costCenter: 'Masraf merkezi kodu', serialNo: 'Seri no', barcode: 'Etiket (barkod)', vendorBillId: 'Alış faturası', warrantyUntil: 'Garanti bitişi', notes: 'Not' })

export function assetExtraQueryHandlers(table: ScopedTable<AssetRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Sabit kıymet bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, AssetTimelineItem[]> = {
    query: GetAssetTimeline,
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
    query: GetAssetCustomFields,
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
