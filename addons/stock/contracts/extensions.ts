/**
 * Stokun genişleme noktaları (Modül Kitapçığı stock, "Sözleşmeler"; Mimari Kitapçık 11.2).
 * Başka modüller stok koduna dokunmadan katkı yapar: quality çıkış kontrolü, edocument e-İrsaliye paneli,
 * quality giriş kontrolünde karantina lokasyonu.
 */
import { defineDecisionPoint, definePanelSlot, defineProviderPoint } from '@atlas/sdk'

export interface CanShipInput {
  readonly transferId: string
  readonly transferNo: string
  readonly warehouseId: string
  readonly sourceType: string
  readonly sourceId: string
  readonly partnerId: string | null
  readonly lines: ReadonlyArray<{ readonly variantId: string; readonly qty: string }>
}

/** Sevk emri doğrulanmadan önce sorulur; bir katkı "hayır" derse gerekçesiyle durur. */
export const CanShip = defineDecisionPoint<CanShipInput>('stock.can-ship')

export interface TransferPanelInput {
  readonly transferId: string
  readonly type: string
  readonly status: string
}

/** Transfer kaydında başka modüllerin paneli (e-İrsaliye, kalite muayenesi). */
export const TransferPanel = definePanelSlot<TransferPanelInput>('stock.transfer-panel')

export interface ReceiptDestinationInput {
  readonly warehouseId: string
  readonly variantId: string
  readonly partnerId: string | null
  readonly sourceType: string
  /** Emrin varsayılan hedef lokasyonu */
  readonly locationId: string
}

/**
 * Mal kabulde satırın hedef lokasyonunu değiştirir (giriş kontrolü varsa karantina). Dönen lokasyon
 * aynı deponun stok lokasyonu olmalı; değilse yok sayılır. Satırda elle seçilen hedef korunur.
 */
export const ReceiptDestination = defineProviderPoint<ReceiptDestinationInput, { readonly locationId: string }>(
  'stock.receipt-destination'
)
