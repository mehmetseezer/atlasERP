import type { ScopedTable } from '@atlas/sdk'
/** Modülün tabloları (infrastructure/tables.ts bağlar). Üreten: atlas module:new */
import type { SettingsRow } from './settings.ts'
import type { StoreRow } from './store.ts'
import type { CashierRow } from './cashier.ts'
import type { RegisterRow } from './register.ts'
import type { GiftCardRow } from './gift-card.ts'
import type { ShiftRow } from './shift.ts'
import type { ReceiptRow } from './receipt.ts'
import type { ApprovalRow, CashMoveRow, CashierPinRow, PaymentRow, ReceiptLineRow } from './detail-rows.ts'
// atlas:row-imports

export interface PosTables {
  settings: ScopedTable<SettingsRow>
  stores: ScopedTable<StoreRow>
  cashiers: ScopedTable<CashierRow>
  registers: ScopedTable<RegisterRow>
  giftCards: ScopedTable<GiftCardRow>
  shifts: ScopedTable<ShiftRow>
  receipts: ScopedTable<ReceiptRow>
  receiptLines: ScopedTable<ReceiptLineRow>
  payments: ScopedTable<PaymentRow>
  cashMoves: ScopedTable<CashMoveRow>
  cashierPins: ScopedTable<CashierPinRow>
  approvals: ScopedTable<ApprovalRow>
  // atlas:table-types
}
