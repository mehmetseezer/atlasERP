/** Bordro dönemleri: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetPeriodTimeline, type PeriodTimelineItem } from '../contracts/index.ts'
import { type PeriodRow } from './period.ts'

const READ = { permission: 'payroll.period.read' } as const
const RESOURCE = 'payroll.period'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'payroll.create-period.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'payroll.update-period.v1': ['Düzenlendi', 'ti ti-pencil'],
  'payroll.calculate-period.v1': ['Hesapla', 'ti ti-arrow-right'],
  'payroll.reopen-period.v1': ['Girişlere geri dön', 'ti ti-arrow-right'],
  'payroll.approve-period.v1': ['Onayla', 'ti ti-arrow-right'],
  'payroll.post-period.v1': ['Kesinleştir', 'ti ti-arrow-right'],
  'payroll.reverse-period.v1': ['Kesinleşmeyi geri al', 'ti ti-arrow-right'],
  'payroll.apply-period-event.v1': ['Olayla güncellendi', 'ti ti-activity'],
  'payroll.apply-period-approval.v1': ['Onay sonucu işlendi', 'ti ti-circle-check'],
})
const LABELS: Readonly<Record<string, string>> = translated({ month: 'Dönem (YYYY-AA)', paymentDate: 'Ödeme tarihi', employeeCount: 'Personel sayısı', grossTotal: 'Brüt toplam (TL)', netTotal: 'Net toplam (TL)', costTotal: 'İşveren maliyeti (TL)', postedOn: 'Kesinleşme tarihi', reverseReason: 'Geri alma nedeni', notes: 'Not' })

export function periodExtraQueryHandlers(table: ScopedTable<PeriodRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, PeriodTimelineItem[]> = {
    query: GetPeriodTimeline,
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
