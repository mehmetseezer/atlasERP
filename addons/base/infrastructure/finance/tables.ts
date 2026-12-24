import type { RegisterContext } from '@atlas/sdk'
import type {
  CurrencyRateRow,
  CurrencyRow,
  FinanceTables,
  IncotermRow,
  PaymentTermLineRow,
  PaymentTermRow,
  TaxCodeRow,
  TaxExemptionRow,
  TaxRow,
  WithholdingLimitRow,
  WithholdingTypeRow,
} from '../../application/ports/finance-store.ts'

export function financeTables(data: RegisterContext['data']): FinanceTables {
  return {
    currencies: data.table<CurrencyRow>('base_currencies'),
    rates: data.table<CurrencyRateRow>('base_currency_rates'),
    taxCodes: data.table<TaxCodeRow>('base_tax_codes'),
    exemptions: data.table<TaxExemptionRow>('base_tax_exemptions'),
    withholdingTypes: data.table<WithholdingTypeRow>('base_withholding_types'),
    withholdingLimits: data.table<WithholdingLimitRow>('base_withholding_limits'),
    incoterms: data.table<IncotermRow>('base_incoterms'),
    taxes: data.table<TaxRow>('base_taxes'),
    paymentTerms: data.table<PaymentTermRow>('base_payment_terms'),
    paymentTermLines: data.table<PaymentTermLineRow>('base_payment_term_lines'),
  }
}
