/** Ölçüm aletleri: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetInstrumentTimeline, type InstrumentTimelineItem } from '../contracts/index.ts'
import type { InstrumentRow } from './rows.ts'

const READ = { permission: 'quality.instrument.read' } as const
const RESOURCE = 'quality.instrument'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'quality.create-instrument.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'quality.update-instrument.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ code: 'Kod', name: 'Ad', serialNo: 'Seri no', location: 'Yeri', intervalDays: 'Kalibrasyon aralığı (gün)', calibratedOn: 'Son kalibrasyon', certificateNo: 'Sertifika no', nextDueOn: 'Sonraki kalibrasyon', responsibleId: 'Sorumlu', active: 'Etkin' })

export function instrumentExtraQueryHandlers(table: ScopedTable<InstrumentRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Ölçüm aleti bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, InstrumentTimelineItem[]> = {
    query: GetInstrumentTimeline,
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
