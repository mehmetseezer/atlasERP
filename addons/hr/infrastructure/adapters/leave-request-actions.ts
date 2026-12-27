/**
 * İzin talepleri: düğmelerin başka modüllerdeki işi (üreten: atlas make:entity). Komutlar çağıranın
 * transaction'ına katılır: biri hata verirse durum da değişmez.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { type CommandBus } from '@atlas/sdk'
import { CancelApproval as BaseCancelApproval, RequestApproval as BaseRequestApproval } from '@atlas/addon-base/contracts'
import type { LeaveRequestActions } from '../../application/leave-request.ts'

/** base onay motoru kendi iznini ister; kullanıcıya neyin eksik olduğu söylenir. */
async function explain<T>(message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthorizationError) throw new AuthorizationError(message, { cause: error })
    throw error
  }
}

export const leaveRequestActions = (commands: () => CommandBus): LeaveRequestActions => ({
  async requestApproval(documentType, record) {
    const result = await explain(
      __('Bu işlem için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı; onay kuralları bu izinle denetlenir.'),
      () =>
        commands().dispatch(BaseRequestApproval, {
          documentType,
          documentId: record.id,
          documentNo: record.number,
          title: sourceText('İzin talebi: {startDate} - {endDate}, {days} gün', { startDate: record.startDate, endDate: record.endDate, days: record.days ?? '0' }),
          link: `/hr/leave-requests/${record.id}`,
        })
    )
    return result.required ? result.requestId : undefined
  },
  async cancelApproval(requestId, record) {
    await explain(
      __('Bu işlem için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı; açık onay talebi kayıtla birlikte kapanır.'),
      () => commands().dispatch(BaseCancelApproval, { requestId, documentId: record.id })
    )
  },
})
