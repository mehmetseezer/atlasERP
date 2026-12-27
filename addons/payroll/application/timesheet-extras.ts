/** Puantajlar: kaydın geçmişi (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetTimesheetTimeline, type TimesheetTimelineItem } from '../contracts/index.ts'
import { type TimesheetRow } from './timesheet.ts'

const READ = { permission: 'payroll.timesheet.read' } as const
const RESOURCE = 'payroll.timesheet'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'payroll.create-timesheet.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'payroll.update-timesheet.v1': ['Düzenlendi', 'ti ti-pencil'],
})
const LABELS: Readonly<Record<string, string>> = translated({ periodId: 'Dönem', employeeId: 'Personel', source: 'Kaynak', sgkDays: 'Prim günü', employedDays: 'İstihdam günü', workedDays: 'Çalışılan gün', weekendDays: 'Hafta tatili', holidayDays: 'Resmî tatil', paidLeaveDays: 'Ücretli izin', unpaidLeaveDays: 'Ücretsiz izin ve devamsızlık', sickDays: 'Rapor (eksik gün)', missingDayCode: 'Eksik gün nedeni', overtimeHours: 'Fazla mesai (saat)', excessHours: 'Fazla süreli çalışma (saat)', holidayWorkDays: 'Tatilde çalışma (ek yevmiye, gün)', note: 'Düzeltme gerekçesi' })

export function timesheetExtraQueryHandlers(table: ScopedTable<TimesheetRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Puantaj bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, TimesheetTimelineItem[]> = {
    query: GetTimesheetTimeline,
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
