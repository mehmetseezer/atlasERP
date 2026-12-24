/** base para birimi ve kur sözleşmeleri (Mimari Kitapçık 4.4: yalnızca adapters/ içinden). */
import { NotFoundError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetCurrencyRate, ListCurrencies } from '@atlas/addon-base/contracts'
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
  }
}
