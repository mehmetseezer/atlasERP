/**
 * İzin talepleri: yayımlanan olaylar ve bildirimler (üreten: atlas make:entity). Kaydı değiştiren her komut
 * buradan geçer; olay ve bildirim aynı transaction'da yazılır.
 */
import { __, sourceText } from '@atlas/kernel'
import type { HandlerContext } from '@atlas/sdk'
import { LeaveApprovedV1, LeaveCancelledV1, type LeaveRequestDto } from '../contracts/index.ts'
import type { LeaveRequestRow, LeaveTables } from './rows.ts'

/** Ne oldu: yeni kayıt, düzenleme (olay ve pano dahil) ya da düğme */
export type LeaveRequestSignal = 'create' | 'update' | 'submit' | 'approve' | 'reject' | 'cancel'

const dmy = (iso: string) => iso.split('-').reverse().join('.')

/** İşlemi yapan kullanıcıya bildirim gitmez (Core); boş alıcı atlanır. */
async function notify(ctx: HandlerContext, to: ReadonlyArray<string | null>, kind: string, title: string, record: Pick<LeaveRequestDto, 'id' | 'number' | 'startDate' | 'endDate' | 'days'>): Promise<void> {
  const users = [...new Set(to.filter((id): id is string => !!id))]
  if (users.length)
    await ctx.notifications.notify(users, {
      kind,
      title,
      body: sourceText('{number} · {startDate} - {endDate} · {days} gün', { number: record.number, startDate: dmy(record.startDate), endDate: dmy(record.endDate), days: record.days ?? '0' }),
      link: `/hr/leave-requests/${record.id}`,
      resource: { type: 'hr.leave-request', id: record.id },
    })
}

export async function signalLeaveRequest(ctx: HandlerContext, on: LeaveRequestSignal, after: LeaveRequestDto, _before?: LeaveRequestDto): Promise<void> {
  if (on === 'submit') await notify(ctx, [after.approverUserId], 'hr.leave-request-requested', sourceText('Onayınızı bekleyen izin talebi'), after)
}

/**
 * Bordro ve proje modüllerinin dinlediği olaylar ile personele bildirim. Kısaltmada aynı talep yeni tarihleriyle
 * yeniden yayımlanır; dinleyen modül `leaveRequestId` ile eski aralığı değiştirir.
 */
export async function announceLeave(t: LeaveTables, ctx: HandlerContext, on: LeaveRequestSignal | 'shorten', after: LeaveRequestRow, before: LeaveRequestRow): Promise<void> {
  const cancelled = on === 'cancel' && before.status === 'approved'
  if (on === 'approve' || on === 'shorten' || cancelled) {
    const type = await t.leaveTypes.findOne({ id: after.type_id })
    const payload = {
      leaveRequestId: after.id,
      employeeId: after.employee_id,
      leaveTypeCode: type?.code ?? '',
      isPaid: type?.is_paid === 1,
      startDate: after.start_date,
      endDate: after.end_date,
      days: after.days ?? '0',
    }
    if (cancelled) ctx.publish(LeaveCancelledV1, payload, { aggregateId: after.id })
    else ctx.publish(LeaveApprovedV1, { ...payload, ...(after.document_no ? { documentNo: after.document_no } : {}) }, { aggregateId: after.id })
  }
  const title = { approve: __('İzin talebiniz onaylandı'), reject: __('İzin talebiniz reddedildi'), cancel: __('İzin talebiniz iptal edildi'), shorten: __('İzniniz kısaltıldı') }[on as string]
  if (!title) return
  const employee = await t.employees.findOne({ id: after.employee_id })
  await notify(ctx, [employee?.user_id ?? null], `hr.leave-request-${on}`, title, toRecord(after))
}

const toRecord = (r: LeaveRequestRow) => ({ id: r.id, number: r.number, startDate: r.start_date, endDate: r.end_date, days: r.days })
