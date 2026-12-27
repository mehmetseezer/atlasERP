/**
 * Bordro dönemleri: düğmelerin başka modüllerdeki işi (üreten: atlas make:entity). Komutlar çağıranın
 * transaction'ına katılır: biri hata verirse durum da değişmez.
 */
import { AuthorizationError, __, sourceText } from '@atlas/kernel'
import { type CommandBus } from '@atlas/sdk'
import { CancelApproval as BaseCancelApproval, RequestApproval as BaseRequestApproval } from '@atlas/addon-base/contracts'
import type { PeriodActions } from '../../application/period.ts'

/** base onay motoru kendi iznini ister; kullanıcıya neyin eksik olduğu söylenir. */
async function explain<T>(message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof AuthorizationError) throw new AuthorizationError(message, { cause: error })
    throw error
  }
}

export const periodActions = (commands: () => CommandBus): PeriodActions => ({
  async requestApproval(documentType, record) {
    const amounts: Readonly<Record<string, readonly [string | null, string]>> = {
      'payroll.period-approve': [record.netTotal, 'TRY'],
    }
    const [amount, currency] = amounts[documentType] ?? [null, '']
    const result = await explain(
      __('Bu işlem için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı; onay kuralları bu izinle denetlenir.'),
      () =>
        commands().dispatch(BaseRequestApproval, {
          documentType,
          documentId: record.id,
          documentNo: record.number,
          title: sourceText('Bordro dönemi: {month}', { month: record.month }).slice(0, 200),
          link: `/payroll/periods/${record.id}`,
          ...(amount ? { amount, currency } : {}),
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
