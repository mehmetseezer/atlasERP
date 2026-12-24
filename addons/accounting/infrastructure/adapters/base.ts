/** base para birimi, kur ve vergi sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetCurrencyRate, ListCurrencies, ListTaxes } from '@atlas/addon-base/contracts'
import type { References } from '../../application/ports/catalog.ts'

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
  }
}
