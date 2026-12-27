/** İzin talepleri: kaydın geçmişi ve özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetLeaveRequestCustomFields, GetLeaveRequestTimeline, type LeaveRequestTimelineItem } from '../contracts/index.ts'
import { type LeaveRequestRow } from './leave-request.ts'
import { visibleLeaveRequest } from './people.ts'
import type { PeopleTables } from './rows.ts'

const READ = { permission: 'hr.leave-request.read' } as const
const RESOURCE = 'hr.leave-request'

/** Komutun geçmişteki adı ve simgesi */
const ACTIONS: Readonly<Record<string, readonly [string, string]>> = translated({
  'hr.create-leave-request.v1': ['Kayıt açıldı', 'ti ti-plus'],
  'hr.update-leave-request.v1': ['Düzenlendi', 'ti ti-pencil'],
  'hr.submit-leave-request.v1': ['Onaya gönder', 'ti ti-arrow-right'],
  'hr.approve-leave-request.v1': ['Onayla', 'ti ti-arrow-right'],
  'hr.reject-leave-request.v1': ['Reddet', 'ti ti-arrow-right'],
  'hr.cancel-leave-request.v1': ['İptal et', 'ti ti-arrow-right'],
  'hr.shorten-leave-request.v1': ['Kısaltıldı', 'ti ti-arrow-back-up'],
  'hr.apply-leave-request-event.v1': ['Olayla güncellendi', 'ti ti-activity'],
  'hr.apply-leave-request-approval.v1': ['Onay sonucu işlendi', 'ti ti-circle-check'],
})
const LABELS: Readonly<Record<string, string>> = translated({ employeeId: 'Personel', typeId: 'İzin türü', startDate: 'Başlangıç', endDate: 'Bitiş (dahil)', halfDay: 'Yarım gün', days: 'İzin günü', documentNo: 'Rapor ya da belge no', reason: 'Açıklama', approverUserId: 'Onaylayan', rejectReason: 'Ret nedeni' })

export function leaveRequestExtraQueryHandlers(t: PeopleTables & { readonly leaveRequests: ScopedTable<LeaveRequestRow> }) {
  const table = t.leaveRequests
  async function assertReadable(id: string, ctx: Parameters<typeof visibleLeaveRequest>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleLeaveRequest(ctx, t))(row)) throw new NotFoundError(__('İzin talebi bulunamadı.'))
  }
  const timeline: QueryHandlerRegistration<{ id: string }, LeaveRequestTimelineItem[]> = {
    query: GetLeaveRequestTimeline,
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
    query: GetLeaveRequestCustomFields,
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
