/** Hasar ve eksik mal: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetClaimTimeline, type ClaimTimelineItem } from '../contracts/index.ts'
import { type ClaimRow } from './claim.ts'

const READ = { permission: 'logistics.claim.read' } as const
const RESOURCE = 'logistics.claim'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'logistics.create-claim.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'logistics.update-claim.v1': ['Düzenlendi', 'ti ti-pencil'],
  'logistics.accept-claim.v1': ['Kabul et', 'ti ti-arrow-right'],
  'logistics.settle-claim.v1': ['Kapat', 'ti ti-arrow-right'],
  'logistics.reject-claim.v1': ['Reddet', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ orderId: 'Taşıma işi', kind: 'Ne oldu', foundOn: 'Öğrenildiği gün', description: 'Açıklama', claimAmount: 'Müşterinin istediği (TL)', agreedAmount: 'Müşteriye ödenecek (TL)', liable: 'Kim karşılayacak', recoverAmount: 'Karşılanacak tutar (TL)', policyNo: 'Sigorta dosya no', ownerId: 'Sorumlu', invoiceId: 'Yansıtma faturası', closeReason: 'Ret nedeni', notes: 'Notlar' })

export function claimExtraQueryHandlers(table: ScopedTable<ClaimRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Hasar kaydı bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ClaimTimelineItem[]> = {
    query: GetClaimTimeline,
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
