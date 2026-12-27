/** Avanslar: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetAdvanceTimeline, type AdvanceTimelineItem } from '../contracts/index.ts'
import { type AdvanceRow } from './advance.ts'

const READ = { permission: 'payroll.advance.read' } as const
const RESOURCE = 'payroll.advance'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'payroll.create-advance.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'payroll.update-advance.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', paidOn: 'Tarih', amount: 'Tutar (TL)', installments: 'Taksit sayısı', remaining: 'Kalan (TL)', notes: 'Açıklama' })

export function advanceExtraQueryHandlers(table: ScopedTable<AdvanceRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Avans bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, AdvanceTimelineItem[]> = {
    query: GetAdvanceTimeline,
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
