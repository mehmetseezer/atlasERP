/** base vergi, kur, ödeme koşulu ve onay sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { AuthorizationError, NotFoundError, __ } from '@atlas/kernel'
import type { CommandBus, QueryBus } from '@atlas/sdk'
import {
  ComputePaymentSchedule,
  GetCompany,
  GetCompanyLogo,
  GetCurrencyRate,
  ListBanks,
  ListColleagues,
  ListCurrencies,
  ListPaymentTerms,
  ListTaxExemptions,
  ListTaxes,
  GetWithholdingLimit,
  ListWithholdingTypes,
  RequestApproval,
  ResolveTaxes,
} from '@atlas/addon-base/contracts'
import type { Approvals, References } from '../../application/ports/catalog.ts'

export function baseReferences(bus: () => QueryBus): References {
  return {
    taxes: async (taxIds, date, direction) =>
      taxIds.length === 0
        ? []
        : (await bus().ask(ResolveTaxes, { taxIds, date, direction })).map((t) => ({
            id: t.id,
            type: t.type,
            name: t.name,
            gibCode: t.gibCode,
            rate: t.rate,
            rateText: t.rateText,
          })),
    allTaxes: async () =>
      (await bus().ask(ListTaxes, {})).map((t) => ({ id: t.id, name: t.name, type: t.type, scope: t.scope })),
    withholdings: async () =>
      (await bus().ask(ListWithholdingTypes, {})).map((w) => ({ code: w.code, name: w.name, rate: w.rate })),
    withholdingLimit: async (date) => (await bus().ask(GetWithholdingLimit, { date }))?.amount,
    exemptions: async () => (await bus().ask(ListTaxExemptions, {})).map((e) => ({ code: e.code, name: e.name })),
    async rate(currencyCode, date) {
      try {
        return (await bus().ask(GetCurrencyRate, { currencyCode, date })).rate
      } catch (error) {
        if (error instanceof NotFoundError) return undefined
        throw error
      }
    },
    currencies: async () => (await bus().ask(ListCurrencies, {})).map((c) => c.code),
    async company() {
      const c = await bus().ask(GetCompany, {})
      return { name: c.legalName, address: c.address, taxNumber: c.taxNumber, taxOffice: c.taxOffice, phone: c.phone, email: c.email, logoUrl: c.logoUrl }
    },
    logo: async () => (await bus().ask(GetCompanyLogo, {})) ?? undefined,
    banks: async () => (await bus().ask(ListBanks, {})).map((b) => ({ id: b.id, name: b.name })),
    users: async () => (await bus().ask(ListColleagues, {})).map((u) => ({ id: u.id, name: u.name })),
    paymentTerms: async () => (await bus().ask(ListPaymentTerms, {})).map((t) => ({ id: t.id, name: t.name })),
    schedule: async (termId, date, amount, currency) =>
      (await bus().ask(ComputePaymentSchedule, { termId, date, amount, currency })).map((s) => ({
        dueDate: s.dueDate,
        amount: s.amount,
      })),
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
            __('Faturayı kesinleştirmek için rolünüzde "Onay taleplerini görüntüle" (base.approval.read) izni de olmalı; onay kuralları bu izinle denetlenir.'),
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
