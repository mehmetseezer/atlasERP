import type { RegisterContext } from '@atlas/sdk'
import type {
  CustomerTermsRow,
  LineRow,
  LostReasonRow,
  MoveRow,
  OrderLineRow,
  OrderRow,
  QuotationRow,
  SalesTables,
  SettingsRow,
} from '../application/rows.ts'

export function salesTables(data: RegisterContext['data']): SalesTables {
  return {
    quotations: data.table<QuotationRow>('sales_quotations'),
    quotationLines: data.table<LineRow>('sales_quotation_lines'),
    orders: data.table<OrderRow>('sales_orders'),
    orderLines: data.table<OrderLineRow>('sales_order_lines'),
    terms: data.table<CustomerTermsRow>('sales_customer_terms'),
    lostReasons: data.table<LostReasonRow>('sales_lost_reasons'),
    settings: data.table<SettingsRow>('sales_settings'),
    moves: data.table<MoveRow>('sales_order_moves'),
  }
}
