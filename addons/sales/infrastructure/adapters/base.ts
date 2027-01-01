/** base vergi, kur ve ortak liste sözleşmeleri (Bölüm 4.4: yalnızca adapters/ içinden). */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import {
  GetCompany,
  GetCompanyLogo,
  GetCurrencyRate,
  ListColleagues,
  ListCurrencies,
  ListIncoterms,
  ListPaymentTerms,
  GetWithholdingLimit,
  ListWithholdingTypes,
  ResolveTaxes,
} from '@atlas/addon-base/contracts'
import type { References } from '../../application/ports/catalog.ts'

export function baseReferences(bus: () => QueryBus): References {
  return {
    taxes: async (taxIds, date) =>
      taxIds.length === 0
        ? []
        : (await bus().ask(ResolveTaxes, { taxIds, date, direction: 'sale' })).map((t) => ({
            id: t.id,
            type: t.type,
            rate: t.rate,
          })),
    withholdingRate: async (code) => (await bus().ask(ListWithholdingTypes, {})).find((w) => w.code === code)?.rate,
    withholdingLimit: async (date) => (await bus().ask(GetWithholdingLimit, { date }))?.amount,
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
    users: async () => (await bus().ask(ListColleagues, {})).map((u) => ({ id: u.id, name: u.name })),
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
        logoUrl: c.logoUrl,
      }
    },
    logo: async () => (await bus().ask(GetCompanyLogo, {})) ?? undefined,
  }
}
