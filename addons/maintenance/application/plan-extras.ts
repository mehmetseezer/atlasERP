/** Bakım planları: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetPlanTimeline, type PlanTimelineItem } from '../contracts/index.ts'
import type { PlanRow } from './rows.ts'

const READ = { permission: 'maintenance.plan.read' } as const
const RESOURCE = 'maintenance.plan'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = {
  'maintenance.create-plan.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'maintenance.update-plan.v1': ['Düzenlendi', 'ti ti-pencil'],
  'maintenance.pause-plan.v1': ['Durdur', 'ti ti-arrow-right'],
  'maintenance.resume-plan.v1': ['Yeniden başlat', 'ti ti-arrow-right'],
  'maintenance.run-plans.v1': ['İş emri açıldı', 'ti ti-clipboard-check'],
  'maintenance.create-meter-reading.v1': ['Sayaç eşiği aşıldı, iş emri açıldı', 'ti ti-gauge'],
  'maintenance.complete-work-order.v1': ['Bakım yapıldı, sonraki hedef güncellendi', 'ti ti-circle-check'],
  'maintenance.cancel-work-order.v1': ['İş emri iptal edildi, sonraki hedefe geçildi', 'ti ti-arrow-right'],
}
const LABELS: Readonly<Record<string, string>> = { name: 'Ad', equipmentId: 'Ekipman', basis: 'Tetikleyici', intervalCount: 'Aralık', intervalUnit: 'Aralık birimi', nextDueOn: 'Sonraki bakım tarihi', meterId: 'Sayaç', meterInterval: 'Sayaç aralığı', nextDueMeter: 'Sonraki eşik (toplam çalışma)', checklistId: 'Kontrol listesi', teamId: 'Ekip', technicianId: 'Teknisyen', priority: 'Öncelik', estimatedMinutes: 'Tahmini süre (dk)', stopsEquipment: 'Bakımda ekipman durur', lastDoneOn: 'Son bakım', lastDoneMeter: 'Son bakımda toplam çalışma', notes: 'Yapılacak iş' }

export function planExtraQueryHandlers(table: ScopedTable<PlanRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError('Bakım planı bulunamadı.')
  }
  const timeline: QueryHandlerRegistration<{ id: string }, PlanTimelineItem[]> = {
    query: GetPlanTimeline,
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
          return { ...base, title: { comment: 'Yorum', note: 'Not', attachment: 'Dosya eklendi' }[e.kind], icon: 'ti ti-message', text: e.body ?? '' }
        const [title, icon] = ACTIONS[e.action ?? ''] ?? ['Güncellendi', 'ti ti-refresh']
        const changed = Object.keys(e.changes ?? {}).flatMap((name) => LABELS[name] ?? [])
        return { ...base, title, icon, text: changed.length ? `Değişen: ${changed.join(', ')}` : '' }
      })
    },
  }
  return [timeline]
}
