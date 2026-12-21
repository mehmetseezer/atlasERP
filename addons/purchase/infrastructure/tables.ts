import type { RegisterContext } from '@atlas/sdk'
import type { PurchaseTables } from '../application/tables.ts'
import type { BidLineRow, BidRow, MatchExceptionRow, RfqLineRow, RfqRow, MoveRow, OrderLineRow, OrderRow, RequisitionLineRow, RequisitionRow, ReturnLineRow, ReturnRow, SettingsRow, SupplierPriceRow } from '../application/rows.ts'
// atlas:row-imports

export function purchaseTables(data: RegisterContext['data']): PurchaseTables {
  return {
    supplierPrices: data.table<SupplierPriceRow>('purchase_supplier_prices'),
    orders: data.table<OrderRow>('purchase_orders'),
    orderLines: data.table<OrderLineRow>('purchase_order_lines'),
    settings: data.table<SettingsRow>('purchase_settings'),
    moves: data.table<MoveRow>('purchase_order_moves'),
    returns: data.table<ReturnRow>('purchase_returns'),
    returnLines: data.table<ReturnLineRow>('purchase_return_lines'),
    requisitions: data.table<RequisitionRow>('purchase_requisitions'),
    requisitionLines: data.table<RequisitionLineRow>('purchase_requisition_lines'),
    matchExceptions: data.table<MatchExceptionRow>('purchase_match_exceptions'),
    rfqs: data.table<RfqRow>('purchase_rfqs'),
    rfqLines: data.table<RfqLineRow>('purchase_rfq_lines'),
    bids: data.table<BidRow>('purchase_bids'),
    bidLines: data.table<BidLineRow>('purchase_bid_lines'),
    // atlas:tables
  }
}
