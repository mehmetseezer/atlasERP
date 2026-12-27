/** Zaman kayıtları: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetTimesheetCustomFields, GetTimesheetTimeline, type TimesheetTimelineItem } from '../contracts/index.ts'
import { visibleTimesheet } from './access.ts'
import type { AccessTables, TimesheetRow } from './rows.ts'

const READ = { permission: 'project.timesheet.read' } as const
const RESOURCE = 'project.timesheet'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'project.create-timesheet.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'project.update-timesheet.v1': ['Düzenlendi', 'ti ti-pencil'],
  'project.submit-timesheet.v1': ['Onaya gönder', 'ti ti-arrow-right'],
  'project.approve-timesheet.v1': ['Onayla', 'ti ti-arrow-right'],
  'project.reject-timesheet.v1': ['Reddet', 'ti ti-arrow-right'],
  'project.withdraw-timesheet.v1': ['Geri çek', 'ti ti-arrow-right'],
  'project.invoice-timesheet.v1': ['Faturala', 'ti ti-arrow-right'],
})
const LABELS: Readonly<Record<string, string>> = translated({ projectId: 'Proje', taskId: 'Görev', userId: 'Kişi', workDate: 'Tarih', hours: 'Süre (saat)', billable: 'Faturalanabilir', description: 'Açıklama', source: 'Kaynak', billRate: 'Faturalanan saat ücreti', invoiceId: 'Fatura', rejectReason: 'Ret nedeni' })

export function timesheetExtraQueryHandlers(t: AccessTables & { readonly timesheets: ScopedTable<TimesheetRow> }) {
  const table = t.timesheets
  async function assertReadable(id: string, ctx: Parameters<typeof visibleTimesheet>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleTimesheet(ctx, t))(row)) throw new NotFoundError(__('Zaman kaydı bulunamadı.'))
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
  const custom: QueryHandlerRegistration<{ id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }> = {
    query: GetTimesheetCustomFields,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { pattern: ID })
      r.done()
      return id ? { id } : {}
    },
    async handle(input, ctx) {
      const definitions = await ctx.customFields.definitions(RESOURCE)
      if (!input.id) return { definitions, values: {} }
      await assertReadable(input.id, ctx)
      return { definitions, values: await ctx.customFields.values(RESOURCE, input.id) }
    },
  }
  return [timeline, custom]
}
