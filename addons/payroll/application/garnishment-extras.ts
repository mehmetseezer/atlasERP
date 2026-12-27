/** İcralar: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetGarnishmentTimeline, type GarnishmentTimelineItem } from '../contracts/index.ts'
import { type GarnishmentRow } from './garnishment.ts'

const READ = { permission: 'payroll.garnishment.read' } as const
const RESOURCE = 'payroll.garnishment'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'payroll.create-garnishment.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'payroll.update-garnishment.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', kind: 'Tür', fileNo: 'Dosya no', office: 'İcra dairesi', receivedOn: 'Tebliğ tarihi', total: 'Borç toplamı (TL)', monthlyAmount: 'Aylık nafaka (TL)', rate: 'Kesinti oranı (%, boşsa yasal üst sınır)', remaining: 'Kalan (TL)', priority: 'Sıra', isActive: 'Etkin' })

export function garnishmentExtraQueryHandlers(table: ScopedTable<GarnishmentRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('İcra bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, GarnishmentTimelineItem[]> = {
    query: GetGarnishmentTimeline,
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
