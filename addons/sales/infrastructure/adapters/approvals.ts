/** base onay motoru (Bölüm 4.4: yalnızca adapters/ içinden). Komut, çağıranın transaction'ına katılır. */
import { AuthorizationError, __ } from '@atlas/kernel'
import type { CommandBus } from '@atlas/sdk'
import { CancelApproval, RequestApproval } from '@atlas/addon-base/contracts'
import type { Approvals } from '../../application/ports/catalog.ts'

export function baseApprovals(bus: () => CommandBus): Approvals {
  return {
    async request(input) {
      try {
        const result = await bus().dispatch(RequestApproval, input)
        return result.required ? { id: result.requestId, no: result.no } : undefined
      } catch (error) {
        // base talep açmak için onay okuma iznini ister; satış kullanıcısına neyin eksik olduğunu söyle.
        if (error instanceof AuthorizationError)
          throw new AuthorizationError(
            __('Siparişi onaylamak için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı; onay kuralları bu izinle denetlenir.'),
            { cause: error }
          )
        throw error
      }
    },
    async cancel(input) {
      try {
        await bus().dispatch(CancelApproval, input)
      } catch (error) {
        if (error instanceof AuthorizationError)
          throw new AuthorizationError(
            __('Onaydaki belgeyi iptal etmek için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı; açık onay talebi belgeyle birlikte kapanır.'),
            { cause: error }
          )
        throw error
      }
    },
  }
}

/** base onay olayları (tüketiciler bu adaptör üzerinden dinler). */
export {
  ApprovalGrantedV1,
  ApprovalRejectedV1,
  ApprovalWithdrawnV1,
  parseApprovalGrantedV1,
  parseApprovalRejectedV1,
  parseApprovalWithdrawnV1,
} from '@atlas/addon-base/contracts'
