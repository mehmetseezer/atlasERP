/** Kıdem ve ihbar hesabı: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetTerminationTimeline, type TerminationTimelineItem } from '../contracts/index.ts'
import { type TerminationRow } from './termination.ts'

const READ = { permission: 'payroll.termination.read' } as const
const RESOURCE = 'payroll.termination'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'payroll.create-termination.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'payroll.update-termination.v1': ['Düzenlendi', 'ti ti-pencil'],
  'payroll.approve-termination.v1': ['Kesinleştir', 'ti ti-arrow-right'],
  'payroll.reverse-termination.v1': ['Kesinleşmeyi geri al', 'ti ti-arrow-back-up'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', hiredOn: 'İşe giriş tarihi', lastDay: 'Son çalışma günü', monthlyWage: 'Aylık brüt ücret (TL)', benefits: 'Aylık yan haklar, brüt (TL)', severanceDue: 'Kıdem tazminatı ödenir', noticeDue: 'İhbar tazminatı ödenir', unusedLeaveDays: 'Kullanılmayan izin (gün)', seniorityDays: 'Kıdem (gün)', noticeWeeks: 'İhbar süresi (hafta)', severance: 'Kıdem tazminatı (TL)', noticePay: 'İhbar tazminatı (TL)', leavePay: 'İzin ücreti (TL)', sgkTotal: 'SGK ve işsizlik, işçi payı (TL)', sgkBase: 'Prime esas kazanç (TL)', sgkEmployer: 'SGK ve işsizlik, işveren payı (TL)', taxBase: 'Gelir vergisi matrahı (TL)', incomeTax: 'Gelir vergisi (TL)', stampTax: 'Damga vergisi (TL)', net: 'Net ödenecek (TL)', reverseReason: 'Geri alma nedeni', notes: 'Not' })

export function terminationExtraQueryHandlers(table: ScopedTable<TerminationRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Çıkış hesabı bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, TerminationTimelineItem[]> = {
    query: GetTerminationTimeline,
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
