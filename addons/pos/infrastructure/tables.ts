import type { RegisterContext } from '@atlas/sdk'
import type { PosTables } from '../application/tables.ts'
import type { SettingsRow } from '../application/settings.ts'
import type { StoreRow } from '../application/store.ts'
import type { CashierRow } from '../application/cashier.ts'
import type { RegisterRow } from '../application/register.ts'
import type { GiftCardRow } from '../application/gift-card.ts'
import type { ShiftRow } from '../application/shift.ts'
import type { ReceiptRow } from '../application/receipt.ts'
// atlas:row-imports

export function posTables(data: RegisterContext['data']): PosTables {
  return {
    settings: data.table<SettingsRow>('pos_settings'),
    stores: data.table<StoreRow>('pos_stores'),
    cashiers: data.table<CashierRow>('pos_cashiers'),
    registers: data.table<RegisterRow>('pos_registers'),
    giftCards: data.table<GiftCardRow>('pos_gift_cards'),
    shifts: data.table<ShiftRow>('pos_shifts'),
    receipts: data.table<ReceiptRow>('pos_receipts'),
    // atlas:tables
  }
}
