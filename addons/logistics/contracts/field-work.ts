/** Saha işleri (ADR-0080): müşteri takip sayfası, şoför konumu, taşıma belgeleri, U-ETDS, nakliyeci karnesi ve hasarın yansıtılması. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { ClaimDto } from './claim.ts'
import type { OrderDto, OrderStatus } from './order.ts'
import type { TripDetailDto } from './trip.ts'

/** Şoförün telefonundan gönderdiği son konum */
export interface TripPositionDto {
  readonly lat: string
  readonly lng: string
  readonly at: string
}

/** İzin: logistics.order.update. Müşteri için takip bağlantısı açar; açıksa yeniler, önceki adres çalışmaz. */
export const OpenOrderTracking = defineCommand<{ readonly id: string }, OrderDto>('logistics.open-order-tracking.v1')
/** İzin: logistics.order.update */
export const CloseOrderTracking = defineCommand<{ readonly id: string }, OrderDto>('logistics.close-order-tracking.v1')

/** Müşterinin gördüğü iş. Tutar, nakliyeci, şoför ve başka müşterinin işi yoktur. */
export interface TrackingPageDto {
  readonly number: string
  readonly customerRef: string
  readonly cargo: string
  readonly status: OrderStatus
  readonly loadOn: string
  readonly unloadOn: string | null
  readonly plates: readonly string[]
  readonly points: ReadonlyArray<{
    readonly kind: 'load' | 'unload'
    readonly place: string
    /** Tamamlandıysa günü; günü bilinmiyorsa boş metin */
    readonly doneOn: string | null
    readonly to: string
  }>
  readonly position: TripPositionDto | null
}
/** İzin: logistics.order.read. Teslimden 30 gün sonra ve iptal edilen işte bulunamaz. */
export const GetTrackingPage = defineQuery<{ readonly id: string }, TrackingPageDto>('logistics.get-tracking-page.v1')

export interface PrintedFileDto {
  readonly filename: string
  readonly data: Uint8Array
}
/** İzin: logistics.trip.read. Nakliyeciye ya da sürücümüze verilen taşıma talimatı (PDF). */
export const GetTripInstructionPdf = defineQuery<{ readonly id: string }, PrintedFileDto>('logistics.get-trip-instruction-pdf.v1')
/** İzin: logistics.order.read. Alıcının imzaladığı teslim tutanağı (PDF). */
export const GetDeliveryNotePdf = defineQuery<{ readonly id: string }, PrintedFileDto>('logistics.get-delivery-note-pdf.v1')

/** İzin: logistics.trip.update. Tehlikeli madde seferinin U-ETDS bildirim numarası; boş metin kaydı siler. */
export const RecordTripUetds = defineCommand<{ readonly id: string; readonly version: number; readonly number: string }, TripDetailDto>('logistics.record-trip-uetds.v1')

export interface CarrierScoreDto {
  readonly carrierId: string
  readonly name: string
  readonly trips: number
  readonly deliveries: number
  readonly onTimePercent: number | null
  readonly problems: number
  readonly claims: number
  /** Nakliyeciye ödenen ya da anlaşılan navlun, KDV hariç TL */
  readonly freight: string
  readonly lastTripOn: string | null
}
/** İzin: logistics.carrier.read. Dönem, seferin çıkış gününe göredir. */
export const ListCarrierScores = defineQuery<{ readonly from?: string; readonly to?: string }, readonly CarrierScoreDto[]>('logistics.list-carrier-scores.v1')

/** İzin: logistics.claim.recharge ve finance.invoice.create. Nakliyecinin karşılayacağı hasar için fatura taslağı açar. */
export const RechargeClaim = defineCommand<{ readonly id: string; readonly version: number }, ClaimDto>('logistics.recharge-claim.v1')
/** İzin: logistics.claim.read. İşin kabul edilen hasarlarında karşılanmayan tutar, TL; hasar yoksa null. */
export const GetOrderClaimLoss = defineQuery<{ readonly id: string }, string | null>('logistics.get-order-claim-loss.v1')
