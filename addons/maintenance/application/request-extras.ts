/** Arıza bildirimleri: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetRequestTimeline, type RequestTimelineItem } from '../contracts/index.ts'
import { visibleRequest } from './access.ts'
import type { MaintenanceTables } from './tables.ts'

const READ = { permission: 'maintenance.request.read' } as const
const RESOURCE = 'maintenance.request'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'maintenance.create-request.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'maintenance.update-request.v1': ['Düzenlendi', 'ti ti-pencil'],
  'maintenance.accept-request.v1': ['Kabul et ve iş emri aç', 'ti ti-arrow-right'],
  'maintenance.reject-request.v1': ['Reddet', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ equipmentId: 'Ekipman', description: 'Sorun', equipmentStopped: 'Ekipman çalışmıyor', priority: 'Öncelik', failureCodeId: 'Arıza kodu', reportedById: 'Bildiren', workOrderId: 'Bakım iş emri', rejectReason: 'Ret nedeni' })

export function requestExtraQueryHandlers(t: MaintenanceTables) {
  const table = t.requests
  async function assertReadable(id: string, ctx: Parameters<typeof visibleRequest>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleRequest(ctx, t))(row)) throw new NotFoundError(__('Arıza bildirimi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, RequestTimelineItem[]> = {
    query: GetRequestTimeline,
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
