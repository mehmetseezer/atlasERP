/** Değişken girişler: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetAdjustmentTimeline, type AdjustmentTimelineItem } from '../contracts/index.ts'
import { type AdjustmentRow } from './adjustment.ts'

const READ = { permission: 'payroll.adjustment.read' } as const
const RESOURCE = 'payroll.adjustment'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'payroll.create-adjustment.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'payroll.update-adjustment.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ periodId: 'Dönem', employeeId: 'Personel', itemId: 'Ödeme ya da kesinti türü', amount: 'Tutar (TL)', note: 'Açıklama' })

export function adjustmentExtraQueryHandlers(table: ScopedTable<AdjustmentRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Değişken giriş bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, AdjustmentTimelineItem[]> = {
    query: GetAdjustmentTimeline,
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
