/** base vergi, para birimi ve kullanıcı sözleşmeleri (Bölüm 4.4: yalnızca adapters/ içinden). */
import type { QueryBus } from '@atlas/sdk'
import { ListColleagues, ListCurrencies, ListTaxes, ResolveTaxes, type TaxDto } from '@atlas/addon-base/contracts'
import type { References, TaxRef } from '../../application/ports/reference.ts'

const toRef = (t: TaxDto): TaxRef => ({
  id: t.id,
  name: t.name,
  type: t.type,
  scope: t.scope,
  rate: t.rate,
  rateText: t.rateText,
  isActive: t.isActive,
})

export function baseReferences(bus: () => QueryBus): References {
  return {
    taxes: async () => (await bus().ask(ListTaxes, {})).map(toRef),
    resolveTaxes: async (taxIds, date, direction) =>
      taxIds.length === 0 ? [] : (await bus().ask(ResolveTaxes, { taxIds, date, direction })).map(toRef),
    currencies: async () => (await bus().ask(ListCurrencies, {})).map((c) => c.code),
    users: async () => (await bus().ask(ListColleagues, {})).map((u) => ({ id: u.id, name: u.name })),
  }
}
