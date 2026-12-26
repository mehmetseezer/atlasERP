import type { RegisterContext } from '@atlas/sdk'
import type {
  CreditRow,
  CustomerTermsRow,
  LineRow,
  LostReasonRow,
  MoveRow,
  ReturnLineRow,
  ReturnReasonRow,
  ReturnRow,
  OrderLineRow,
  OrderRow,
  QuotationRow,
  SalesTables,
  SettingsRow,
} from '../application/rows.ts'
import type { TeamRow } from '../application/team.ts'
import type { TeamLineRow } from '../application/team-line.ts'
import type { TargetRow } from '../application/target.ts'
import type { TargetLineRow } from '../application/target-line.ts'
import type { DiscountAgreementRow } from '../application/discount-agreement.ts'
// atlas:row-imports

export function salesTables(data: RegisterContext['data']): SalesTables {
  return {
    credits: data.table<CreditRow>('sales_order_credits'),
    quotations: data.table<QuotationRow>('sales_quotations'),
    quotationLines: data.table<LineRow>('sales_quotation_lines'),
    orders: data.table<OrderRow>('sales_orders'),
    orderLines: data.table<OrderLineRow>('sales_order_lines'),
    terms: data.table<CustomerTermsRow>('sales_customer_terms'),
    lostReasons: data.table<LostReasonRow>('sales_lost_reasons'),
    settings: data.table<SettingsRow>('sales_settings'),
    moves: data.table<MoveRow>('sales_order_moves'),
    returnReasons: data.table<ReturnReasonRow>('sales_return_reasons'),
    returns: data.table<ReturnRow>('sales_returns'),
    returnLines: data.table<ReturnLineRow>('sales_return_lines'),
    teams: data.table<TeamRow>('sales_teams'),
    teamLines: data.table<TeamLineRow>('sales_team_lines'),
    targets: data.table<TargetRow>('sales_targets'),
    targetLines: data.table<TargetLineRow>('sales_target_lines'),
    discountAgreements: data.table<DiscountAgreementRow>('sales_discount_agreements'),
    // atlas:tables
  }
}
