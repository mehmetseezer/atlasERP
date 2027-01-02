/**
 * Transfer tamamlandı olayları (Modül Kitapçığı stock, "Sözleşmeler"): sevk, mal kabul ve
 * müşteri iadesi aynı yükü taşır. İskelet `atlas make:event` ile üretildi.
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'
import { arr, decimal, nullable, obj, optText, text } from './parse.ts'

export interface TransferDoneLine {
  readonly lineId: string
  /** Kaynak belgenin satırı (satış siparişi satırı vb.) */
  readonly sourceLineId: string
  readonly variantId: string
  /** Satırın biriminde (`uomCode`) yapılan miktar */
  readonly qty: string
  readonly uomCode: string
  /** Aynı miktar stok biriminde; lot miktarları da stok birimindedir (stock 0.7.0) */
  readonly stockQty?: string
  /** Mal karantina lokasyonuna girdi (stock 0.7.0) */
  readonly quarantined?: boolean
  readonly lots: ReadonlyArray<{ readonly code: string; readonly qty: string }>
}

export interface TransferDoneV1Payload {
  readonly transferId: string
  readonly transferNo: string
  readonly warehouseId: string
  /** Kaynak belge türü: satış siparişi için `sales.order`; elle açılan emirde boş */
  readonly sourceType: string
  readonly sourceId: string
  readonly sourceNo: string
  readonly partnerId: string | null
  /** Mal şirketin değilse sahibi cari (stock 0.10.0) */
  readonly ownerId?: string
  readonly doneDate: string
  /**
   * e-İrsaliye için (iş kuralı 10). Taşıyıcının vergi numarası ve sürücünün TCKN'si olayda taşınmaz; `GetTransfer`
   * ile okunur (ADR-0017).
   */
  readonly carrier: string
  readonly vehiclePlate: string
  readonly trailerPlate: string
  readonly driverName: string
  readonly lines: readonly TransferDoneLine[]
}

/** Sevk tamamlandı (iş kuralı 10): sales sevk miktarını, edocument e-İrsaliyeyi işler. */
export const DeliveryDoneV1 = defineEvent<TransferDoneV1Payload>('stock.delivery-done.v1')
/** Mal kabul tamamlandı: purchase kabul miktarını işler. */
export const ReceiptDoneV1 = defineEvent<TransferDoneV1Payload>('stock.receipt-done.v1')
/** Müşteri iadesi girişi tamamlandı. */
export const ReturnReceivedV1 = defineEvent<TransferDoneV1Payload>('stock.return-received.v1')
/** Tedarikçiye iade çıkışı tamamlandı: purchase, stokta açılan iadeyi siparişe işler. */
export const ReturnShippedV1 = defineEvent<TransferDoneV1Payload>('stock.return-shipped.v1')

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parseTransferDoneV1(payload: unknown): TransferDoneV1Payload {
  const v = obj(payload)
  return {
    transferId: text(v, 'transferId'),
    transferNo: text(v, 'transferNo'),
    warehouseId: text(v, 'warehouseId'),
    sourceType: optText(v, 'sourceType'),
    sourceId: optText(v, 'sourceId'),
    sourceNo: optText(v, 'sourceNo'),
    partnerId: nullable(v, 'partnerId'),
    ...(optText(v, 'ownerId') ? { ownerId: optText(v, 'ownerId') } : {}),
    doneDate: text(v, 'doneDate'),
    carrier: optText(v, 'carrier'),
    vehiclePlate: optText(v, 'vehiclePlate'),
    trailerPlate: optText(v, 'trailerPlate'),
    driverName: optText(v, 'driverName'),
    lines: arr(v, 'lines').map((l) => ({
      lineId: text(l, 'lineId'),
      sourceLineId: optText(l, 'sourceLineId'),
      variantId: text(l, 'variantId'),
      qty: decimal(l, 'qty'),
      uomCode: text(l, 'uomCode'),
      ...(l['stockQty'] === undefined ? {} : { stockQty: decimal(l, 'stockQty') }),
      ...(l['quarantined'] === true ? { quarantined: true } : {}),
      lots: arr(l, 'lots').map((x) => ({ code: text(x, 'code'), qty: decimal(x, 'qty') })),
    })),
  }
}
