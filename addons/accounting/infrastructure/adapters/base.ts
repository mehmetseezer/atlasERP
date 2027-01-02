/** base para birimi, kur, vergi ve onay sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import { GetCurrencyRate, ListColleagues, ListCurrencies, ListTaxes, RequestApproval } from '@atlas/addon-base/contracts'
import type { Approvals, References } from '../../application/ports/catalog.ts'

export function baseReferences(bus: () => QueryBus): References {
  return {
    async rate(currencyCode, date) {
      try {
        return (await bus().ask(GetCurrencyRate, { currencyCode, date })).rate
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    currencies: async () => (await bus().ask(ListCurrencies, {})).map((c) => c.code),
    taxes: async () => (await bus().ask(ListTaxes, {})).map((t) => ({ id: t.id, name: t.name })),
    users: async () => (await bus().ask(ListColleagues, {})).map((u) => ({ id: u.id, name: u.name })),
  }
}

/** Komut, çağıranın transaction'ına katılır. */
export function baseApprovals(bus: () => CommandBus): Approvals {
  return {
    async request(input) {
      try {
        const result = await bus().dispatch(RequestApproval, input)
        return result.required ? { id: result.requestId, no: result.no } : undefined
      } catch (error) {
        if (error instanceof AuthorizationError)
          throw new AuthorizationError(
            __('Onay eşiğindeki fişi onaya göndermek için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı.'),
            { cause: error }
          )
        throw error
      }
    },
  }
}

export {
  ApprovalGrantedV1,
  ApprovalRejectedV1,
  ApprovalWithdrawnV1,
  parseApprovalGrantedV1,
  parseApprovalRejectedV1,
  parseApprovalWithdrawnV1,
} from '@atlas/addon-base/contracts'
