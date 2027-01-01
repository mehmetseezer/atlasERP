/** Ek ücretler, toplu fatura, depoda bekleme ücreti ve sefer avansları (ADR-0077). Tutarlar KDV hariç TL'dir. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { Choice } from './operations.ts'
import type { OrderDto } from './order.ts'
import type { OrderChargeKind } from './order-charge.ts'

type Ref = { readonly id: string; readonly version: number }

/** İzin: logistics.order.update. İşin ek ücretlerini verilen listeye eşitler; faturalanan işte değişmez. */
export const SaveOrderCharges = defineCommand<Ref & { readonly charges: ReadonlyArray<{ readonly kind: OrderChargeKind; readonly description?: string; readonly amount: string }> }, OrderDto>('logistics.save-order-charges.v1')
/** İzin: logistics.order.update. Yükün depomuzda geçen gününden ve ayarlardaki palet fiyatından ücreti hesaplar, işe yazar. */
export const ChargeStorage = defineCommand<Ref, OrderDto>('logistics.charge-storage.v1')

/** Müşteriye faturalanmayı bekleyen iş; iptal edilen işte yalnızca ek ücretler */
export interface InvoiceableOrderDto {
  readonly id: string
  readonly number: string
  readonly customerId: string
  readonly customerName: string
  readonly customerRef: string
  readonly route: string
  /** Teslim ya da iptal günü */
  readonly date: string
  /** Faturanın düzenlenmesi gereken son gün */
  readonly dueOn: string
  readonly amount: string
  readonly cancelled: boolean
  /** Ayar açıkken imzalı irsaliyesi dönmemiş iş; faturalanamaz */
  readonly podMissing: boolean
}
/** İzin: logistics.order.invoice */
export const ListInvoiceableOrders = defineQuery<Record<string, never>, readonly InvoiceableOrderDto[]>('logistics.list-invoiceable-orders.v1')
/** İzin: logistics.order.invoice. Aynı müşterinin işlerini tek fatura taslağında toplar. */
export const InvoiceOrders = defineCommand<{ readonly ids: readonly string[] }, { readonly invoiceId: string }>('logistics.invoice-orders.v1')

export type TripAdvancePayee = 'driver' | 'carrier'
export type TripAdvanceState = 'open' | 'paid' | 'cancelled' | 'unknown'
export interface TripAdvanceDto {
  readonly id: string
  readonly payee: TripAdvancePayee
  readonly date: string
  readonly amount: string
  readonly note: string
  /** Finanstaki durumu; görme izni yoksa `unknown` */
  readonly state: TripAdvanceState
  /** Nakliyeci avansında finanstaki ödemenin kimliği */
  readonly paymentId: string | null
}
export interface TripAdvancesDto {
  readonly rows: readonly TripAdvanceDto[]
  readonly total: string
  /** Şoförün avansından harcadığı ya da nakliyeciye ödenecek tutar */
  readonly against: string
  /** total - against: şoförde artı para, nakliyecide fazla ödenen */
  readonly balance: string
}
/** İzin: logistics.trip.read */
export const GetTripAdvances = defineQuery<{ readonly id: string }, TripAdvancesDto>('logistics.get-trip-advances.v1')
/** İzin: logistics.trip.advance. Nakliyeciye ödemenin çıkacağı TL kasa ve banka hesapları */
export const ListAdvanceAccounts = defineQuery<Record<string, never>, readonly Choice[]>('logistics.list-advance-accounts.v1')
/**
 * İzin: logistics.trip.advance. Kendi aracımızda şoför için finansta ödeme talebi, piyasadan araçta nakliyeci için avans
 * ödemesi taslağı açar (`accountId` zorunlu); parayı finans öder.
 */
export const GiveTripAdvance = defineCommand<{ readonly id: string; readonly amount: string; readonly date?: string; readonly note?: string; readonly accountId?: string }, TripAdvancesDto>('logistics.give-trip-advance.v1')
/** İzin: logistics.trip.advance. Ödenmemiş avansı finanstaki kaydıyla birlikte geri çeker. */
export const WithdrawTripAdvance = defineCommand<{ readonly id: string; readonly advanceId: string }, TripAdvancesDto>('logistics.withdraw-trip-advance.v1')
