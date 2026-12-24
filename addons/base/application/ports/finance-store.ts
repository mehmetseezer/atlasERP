import type { ScopedTable } from '@atlas/sdk'
import type { TcmbRateInput } from '../../contracts/index.ts'

/** Finansal ana veri tabloları (0006_create_financial_data.sql). */

export type CurrencyRow = {
  code: string
  numeric_code: string
  name: string
  symbol: string
  minor_units: number
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type CurrencyRateRow = {
  id: string
  currency_code: string
  rate_date: string
  type: string
  /** 10^6 ölçekli TL karşılığı */
  rate: number
  source: string
  version: number
  created_at: string
  updated_at: string
}

export type TaxCodeRow = { code: string; name: string }

export type TaxExemptionRow = { code: string; name: string; type: string; is_active: number }

export type WithholdingTypeRow = {
  code: string
  name: string
  numerator: number
  denominator: number
  is_active: number
}

export type WithholdingLimitRow = { valid_from: string; amount: string }

export type IncotermRow = { code: string; name: string; transport: string; sequence: number; is_active: number }

export type TaxRow = {
  id: string
  company_id: string
  type: string
  name: string
  rate_numerator: number
  rate_denominator: number
  scope: string
  gib_code: string
  exemption_code: string
  withholding_code: string
  valid_from: string
  valid_to: string
  replaced_by_id: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type PaymentTermRow = {
  id: string
  company_id: string
  name: string
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

export type PaymentTermLineRow = {
  id: string
  term_id: string
  sequence: number
  percent: number
  days: number
  day_of_month: number
}

export interface FinanceTables {
  readonly currencies: ScopedTable<CurrencyRow>
  readonly rates: ScopedTable<CurrencyRateRow>
  readonly taxCodes: ScopedTable<TaxCodeRow>
  readonly exemptions: ScopedTable<TaxExemptionRow>
  readonly withholdingTypes: ScopedTable<WithholdingTypeRow>
  readonly withholdingLimits: ScopedTable<WithholdingLimitRow>
  readonly incoterms: ScopedTable<IncotermRow>
  readonly taxes: ScopedTable<TaxRow>
  readonly paymentTerms: ScopedTable<PaymentTermRow>
  readonly paymentTermLines: ScopedTable<PaymentTermLineRow>
}

/** TCMB günlük kur bülteni. */
export interface TcmbBulletin {
  /** Bülten tarihi, YYYY-MM-DD */
  readonly date: string
  readonly rates: readonly TcmbRateInput[]
}

/**
 * Kur kaynağı (TCMB). `date` verilmezse bugünün bülteni okunur. O gün bülten yoksa (hafta sonu,
 * resmî tatil) undefined döner; ağ ve biçim hataları fırlatılır ki iş yeniden denensin.
 */
export interface RateSource {
  fetchBulletin(date?: string): Promise<TcmbBulletin | undefined>
}
