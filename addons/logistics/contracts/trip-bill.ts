/** Seferin nakliyeci faturası: gelen faturayı bağlama ve faturadan sefere dönüş (ADR-0075). */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { TripDetailDto } from './trip.ts'

export interface TripBillChoiceDto {
  readonly id: string
  /** Numara, gün ve durum */
  readonly label: string
  /** Faturanın henüz bir sefere bağlanmamış tutarı, KDV hariç TL */
  readonly remaining: string
}
/** İzin: logistics.trip.bill ve finance.vendor-bill.read. Nakliyecinin bu sefere bağlanabilecek faturaları. */
export const ListTripBillChoices = defineQuery<{ readonly id: string }, readonly TripBillChoiceDto[]>('logistics.list-trip-bill-choices.v1')

/** İzin: logistics.trip.bill. Gelen faturanın bir bölümünü ya da tamamını sefere bağlar; tutar verilmezse faturanın bağlanmamış kalanı. */
export const LinkTripBill = defineCommand<{ readonly id: string; readonly version: number; readonly billId: string; readonly amount?: string }, TripDetailDto>('logistics.link-trip-bill.v1')
/** İzin: logistics.trip.bill. Elle bağlanan faturayı ayırır; fatura değişmez. */
export const UnlinkTripBill = defineCommand<{ readonly id: string; readonly version: number }, TripDetailDto>('logistics.unlink-trip-bill.v1')

export interface InvoiceWorkDto {
  readonly kind: 'trip' | 'order'
  readonly id: string
  readonly number: string
  readonly detail: string
  /** Seferde nakliyeciyle anlaşılan, işte satış tutarı */
  readonly agreed: string | null
  /** Faturanın bu kayda düşen tutarı */
  readonly amount: string | null
}
/** İzin: logistics.trip.read. Faturanın bağlı olduğu seferler ve taşıma işleri. */
export const GetInvoiceWork = defineQuery<{ readonly invoiceId: string }, readonly InvoiceWorkDto[]>('logistics.get-invoice-work.v1')
