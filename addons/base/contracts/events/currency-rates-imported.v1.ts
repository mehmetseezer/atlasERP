import { defineEvent } from '@atlas/sdk'

/** Günlük kurlar alındı (TCMB bülten tarihi ve kuru yazılan para birimleri). */
export interface CurrencyRatesImportedV1Payload {
  readonly date: string
  readonly currencies: readonly string[]
}

export const CurrencyRatesImportedV1 = defineEvent<CurrencyRatesImportedV1Payload>('base.currency-rates-imported.v1')

export function parseCurrencyRatesImportedV1(payload: unknown): CurrencyRatesImportedV1Payload {
  const v = payload as Partial<CurrencyRatesImportedV1Payload> | null
  if (typeof v?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) throw new Error('date YYYY-MM-DD olmalı')
  if (!Array.isArray(v.currencies) || v.currencies.some((c) => typeof c !== 'string')) {
    throw new Error('currencies metin dizisi olmalı')
  }
  return { date: v.date, currencies: [...v.currencies] }
}
