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
  /** Malın sahibi cari; şirketin malında yoktur (stock 0.10.0) */
  readonly ownerId?: string
  /** `qty` satırın biriminde, `stockQty` stok birimindedir */
  readonly lines: ReadonlyArray<{ readonly variantId: string; readonly qty: string; readonly stockQty?: string }>
}

/** Sevk emri doğrulanmadan önce sorulur; bir katkı "hayır" derse gerekçesiyle durur. */
export const CanShip = defineDecisionPoint<CanShipInput>('stock.can-ship')

/** Kapalı muhasebe dönemine tarihli stok hareketi yapılamaz (iş kuralı 9); dönemi accounting bilir (ADR-0034). */
export const CanMoveStockOnDate = defineDecisionPoint<{ readonly date: string }>('stock.can-move-on-date')

export interface TransferPanelInput {
  readonly transferId: string
  readonly type: string
  readonly status: string
}

/** Transfer kaydında başka modüllerin paneli (e-İrsaliye, kalite muayenesi). */
export const TransferPanel = definePanelSlot<TransferPanelInput>('stock.transfer-panel')

/** Sayım kaydında başka modüllerin paneli */
export const CountPanel = definePanelSlot<{ readonly countId: string; readonly status: string }>('stock.count-panel')

export interface ReceiptDestinationInput {
  readonly warehouseId: string
  readonly variantId: string
  readonly partnerId: string | null
  readonly sourceType: string
  /** Emrin varsayılan hedef lokasyonu */
  readonly locationId: string
}

/**
 * Dönen lokasyon aynı deponun stok lokasyonu olmalı; değilse yok sayılır. `quarantine` deponun karantina
 * lokasyonunu seçer; lokasyon yoksa stok açar, katkı veren modül lokasyon bilmek zorunda kalmaz.
 */
export type ReceiptDestinationAnswer = { readonly locationId: string } | { readonly quarantine: true }

/** Mal kabulde satırın hedef lokasyonunu değiştirir (giriş kontrolü varsa karantina). Satırda elle seçilen hedef korunur. */
export const ReceiptDestination = defineProviderPoint<ReceiptDestinationInput, ReceiptDestinationAnswer>('stock.receipt-destination')
