/** Dinlenen olayın çözülmüş hâli: fişi oluşturulacak belge ya da asıl belgenin iptali. */
import type { CashEntryDocument, FxDifferenceDocument, FxRevaluationDocument, InstrumentSlipDocument, InvoiceDocument, PaymentDocument } from './finance-events.ts'
import type { AssetDisposalDocument, AssetRevaluationDocument, DepreciationDocument } from './asset-events.ts'
import type { PayrollPeriodDocument, SeveranceProvisionDocument, TerminationDocument } from './payroll-events.ts'
import type { ExpenseSource } from '../../domain/posting.ts'
import type { StockValuationDocument } from './stock-events.ts'

export interface SourceDocument {
  readonly type:
    | 'invoice'
    | 'payment'
    | 'cash_entry'
    | 'instrument_slip'
    | 'fx_difference'
    | 'fx_revaluation'
    | 'fx_revaluation_reversal'
    | 'payroll_period'
    | 'termination'
    | 'severance_provision'
    | 'stock_transfer'
    | 'stock_count'
    | 'stock_move'
    | 'depreciation'
    | 'disposal'
    | 'revaluation'
    | 'expense'
  readonly id: string
  readonly no: string
  /** İptalde ters kaydın tarihi; olayda yoksa boş */
  readonly date: string
}

export type SourceEventDocument = { readonly source: SourceDocument } & (
  | { readonly kind: 'invoice'; readonly payload: InvoiceDocument }
  | { readonly kind: 'payment'; readonly payload: PaymentDocument }
  | { readonly kind: 'cash_entry'; readonly payload: CashEntryDocument }
  | { readonly kind: 'instrument_slip'; readonly payload: InstrumentSlipDocument }
  | { readonly kind: 'fx_difference'; readonly payload: FxDifferenceDocument }
  | { readonly kind: 'fx_revaluation'; readonly payload: FxRevaluationDocument }
  | { readonly kind: 'payroll'; readonly payload: PayrollPeriodDocument }
  | { readonly kind: 'termination'; readonly payload: TerminationDocument }
  | { readonly kind: 'severance_provision'; readonly payload: SeveranceProvisionDocument }
  | { readonly kind: 'stock'; readonly payload: StockValuationDocument }
  | { readonly kind: 'depreciation'; readonly payload: DepreciationDocument }
  | { readonly kind: 'disposal'; readonly payload: AssetDisposalDocument }
  | { readonly kind: 'revaluation'; readonly payload: AssetRevaluationDocument }
  | { readonly kind: 'expense'; readonly payload: ExpenseSource }
  | { readonly kind: 'cancelled'; readonly reason: string }
)

/** Olay içeriğini çözer; biçimi bozuksa hata verir. */
export type ReadSourceEvent = (eventType: string, payload: unknown) => SourceEventDocument

/** `finance.invoice-posted.v1` → `finance` */
export const sourceModule = (eventType: string): string => eventType.slice(0, eventType.indexOf('.'))
