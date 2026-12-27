/** Hasar ve cezalar: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetIncidentTimeline, type IncidentTimelineItem } from '../contracts/index.ts'
import { visibleIncident, type IncidentRow } from './incident.ts'

const READ = { permission: 'fleet.incident.read' } as const
const RESOURCE = 'fleet.incident'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'fleet.create-incident.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'fleet.update-incident.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ vehicleId: 'Araç', type: 'Tür', occurredOn: 'Tarih', driverId: 'Sürücü', driverUserId: 'Sürücünün kullanıcısı', amount: 'Tutar (TL)', referenceNo: 'Tutanak no', dueOn: 'Son ödeme tarihi', chargedToDriver: 'Sürücüye yansıtılacak', location: 'Yer', description: 'Açıklama' })

export function incidentExtraQueryHandlers(table: ScopedTable<IncidentRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleIncident>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleIncident(ctx))(row)) throw new NotFoundError(__('Hasar ve ceza bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, IncidentTimelineItem[]> = {
    query: GetIncidentTimeline,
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
