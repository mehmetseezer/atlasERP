/** Fişler: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetReceiptCustomFields, GetReceiptTimeline, type ReceiptTimelineItem } from '../contracts/index.ts'
import { visibleReceipt, type ReceiptTeams, type ReceiptRow } from './receipt.ts'

const READ = { permission: 'pos.receipt.read' } as const
const RESOURCE = 'pos.receipt'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'pos.create-receipt.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'pos.update-receipt.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ kind: 'Tür', status: 'Durum', shiftId: 'Vardiya', registerId: 'Kasa', storeId: 'Mağaza', cashierId: 'Kasiyer', partnerId: 'Müşteri', soldOn: 'Tarih', soldAt: 'Saat', subtotal: 'Matrah (TL)', discountTotal: 'İskonto (TL)', taxTotal: 'KDV (TL)', total: 'Toplam (TL)', ecrReceiptNo: 'ÖKC fiş no', ecrStatus: 'ÖKC durumu', earchiveNo: 'e-Arşiv no', originalId: 'İade edilen fiş', giftCardId: 'Hediye çeki', approvedById: 'Onaylayan', offline: 'Çevrim dışı satış', offlineUuid: 'İşlem kimliği', buyer: 'Fatura alıcısı', reviewNote: 'Kontrol notu', notes: 'Not' })

export function receiptExtraQueryHandlers(table: ScopedTable<ReceiptRow>, teams: ReceiptTeams) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleReceipt>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleReceipt(ctx, teams))(row)) throw new NotFoundError(__('Fiş bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ReceiptTimelineItem[]> = {
    query: GetReceiptTimeline,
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
    query: GetReceiptCustomFields,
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
