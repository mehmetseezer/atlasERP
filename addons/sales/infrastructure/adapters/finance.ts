/**
 * finance opsiyonel bağımlılığı (Modül Kitapçığı sales, iş kuralı 5): carinin açık bakiyesi
 * finance `GetPartnerExposure` sorgusundan gelir. finance kurulu değilse bakiye bilinmiyor sayılır
 * ve kredi kontrolü yalnızca açık siparişlerle yapılır.
 */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { GetPartnerExposure } from '@atlas/addon-finance/contracts'
import type { Finance, Modules } from '../../application/ports/catalog.ts'

export function financeBalances(bus: () => QueryBus, modules: Modules): Finance {
  return {
    async partnerBalance(customerId) {
      if (!modules.has('finance')) return null
      try {
        return (await bus().ask(GetPartnerExposure, { partnerId: customerId })).total
      } catch (error) {
        if (error instanceof AuthorizationError)
          throw new AuthorizationError(
            'Kredi kontrolü için rolünüzde "Cari bakiye, ekstre ve risk kullanımını görüntüle" (finance.ledger.read) izni de olmalı.',
            { cause: error }
          )
        throw error
      }
    },
  }
}
