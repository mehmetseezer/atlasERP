/** Vardiyalar: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetShiftTimeline, type ShiftTimelineItem } from '../contracts/index.ts'
import { visibleShift, type ShiftTeams, type ShiftRow } from './shift.ts'

const READ = { permission: 'pos.shift.read' } as const
const RESOURCE = 'pos.shift'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'pos.create-shift.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'pos.update-shift.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ registerId: 'Kasa', storeId: 'Mağaza', cashierId: 'Kasiyer', status: 'Durum', openedAt: 'Açılış', openingCash: 'Kasa devir tutarı (TL)', closedAt: 'Kapanış', expectedCash: 'Beklenen nakit (TL)', countedCash: 'Sayılan nakit (TL)', difference: 'Fark (TL)', approvedById: 'Farkı onaylayan', zReportNo: 'Z raporu no', receiptCount: 'Fiş sayısı', salesTotal: 'Satış (TL)', returnTotal: 'İade (TL)', cashTotal: 'Net nakit (TL)', cardTotal: 'Net kart (TL)', giftTotal: 'Hediye çeki (TL)', invoiceId: 'Toplu fatura', returnInvoiceId: 'Toplu iade faturası', postError: 'Aktarım hatası', note: 'Not' })

export function shiftExtraQueryHandlers(table: ScopedTable<ShiftRow>, teams: ShiftTeams) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleShift>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleShift(ctx, teams))(row)) throw new NotFoundError(__('Vardiya bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, ShiftTimelineItem[]> = {
    query: GetShiftTimeline,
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
