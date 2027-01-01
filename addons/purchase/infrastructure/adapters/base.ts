/** base vergi, kur, ortak liste ve onay sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import {
  GetCompany,
  GetCompanyLogo,
  GetCurrencyRate,
  ListColleagues,
  ListCurrencies,
  ListIncoterms,
  ListPaymentTerms,
  ListWithholdingTypes,
  CancelApproval,
  RequestApproval,
  ResolveTaxes,
} from '@atlas/addon-base/contracts'
import type { Approvals, References } from '../../application/ports/catalog.ts'

export function baseReferences(bus: () => QueryBus): References {
  return {
    taxes: async (taxIds, date) =>
      taxIds.length === 0
        ? []
        : (await bus().ask(ResolveTaxes, { taxIds, date, direction: 'purchase' })).map((t) => ({
            id: t.id,
            type: t.type,
            rate: t.rate,
          })),
    withholdings: async () =>
      (await bus().ask(ListWithholdingTypes, {})).map((w) => ({ code: w.code, name: w.name, rate: w.rate })),
    async rate(currencyCode, date) {
      try {
        return (await bus().ask(GetCurrencyRate, { currencyCode, date })).rate
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    currencies: async () => (await bus().ask(ListCurrencies, {})).map((c) => c.code),
    paymentTerms: async () => (await bus().ask(ListPaymentTerms, {})).map((t) => ({ id: t.id, name: t.name })),
    incoterms: async () => (await bus().ask(ListIncoterms, {})).map((i) => ({ code: i.code, name: i.name })),
    async company() {
      const c = await bus().ask(GetCompany, {})
      return {
        legalName: c.legalName,
        tradeName: c.tradeName,
        address: c.address,
        phone: c.phone,
        email: c.email,
        taxOffice: c.taxOffice,
        taxNumber: c.taxNumber,
        mersisNo: c.mersisNo,
      }
    },
    logo: async () => (await bus().ask(GetCompanyLogo, {})) ?? undefined,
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
            __('Siparişi onaylamak veya talebi onaya göndermek için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı; onay kuralları bu izinle denetlenir.'),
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
