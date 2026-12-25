/** Tahsilat, ödeme ve kapatma sözleşmeleri (Modül Kitapçığı finance, "Sözleşmeler" ve iş kuralı 8). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'
import type { InvoiceSourceDto, InvoiceTypeDto } from './invoices.ts'
import type { SettlementDto } from './ledger.ts'

/** `in`: tahsilat, `out`: ödeme */
export type PaymentDirectionDto = 'in' | 'out'
export type PaymentStatusDto = 'draft' | 'posted' | 'cancelled'
export type PaymentMethodDto = 'cash' | 'bank' | 'credit_card'

export interface PaymentAllocationInput {
  readonly invoiceId: string
  /** Verilmezse faturanın en eski açık taksitinden başlanır */
  readonly installmentId?: string
  readonly amount: string
}

export interface PaymentInput {
  readonly partnerId: string
  /** Boşsa bugün; kur bu tarihte sabitlenir */
  readonly date?: string
  /** Boşsa hesaptan türetilir; verilirse hesapla uyuşmalıdır */
  readonly method?: PaymentMethodDto
  /** Kasa ya da banka hesabı (tam olarak biri); para birimi hesabınkidir */
  readonly cashboxId?: string
  readonly bankAccountId?: string
  readonly amount: string
  /** true: otomatik kapatma yapılmaz, tutar avans kalır */
  readonly isAdvance?: boolean
  readonly reference?: string
  readonly notes?: string
  /** Boşsa ve otomatik kapatma açıksa FIFO; doluysa dağıtılmayan kısım avans kalır */
  readonly allocations?: readonly PaymentAllocationInput[]
}

/** Kaynak modülün kaydı (ör. pos vardiya kapanışı): açılır ve hemen kesinleşir. */
export type RegisterPaymentInput = PaymentInput & {
  readonly direction: PaymentDirectionDto
  readonly source?: InvoiceSourceDto
  readonly idempotencyKey?: string
}

export interface PaymentDto {
  readonly id: string
  readonly number: string
  readonly direction: PaymentDirectionDto
  readonly status: PaymentStatusDto
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  readonly date: string
  readonly method: PaymentMethodDto
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly accountName: string
  readonly currencyCode: string
  readonly rate: string
  readonly amount: string
  readonly amountLocal: string
  /** Dağıtılmamış (avans) tutar; kesinleşmemişse 0 */
  readonly residual: string
  readonly isAdvance: boolean
  readonly reference: string
  readonly notes: string
  readonly source: InvoiceSourceDto | null
  readonly cancelReason: string
  readonly version: number
}

export interface OpenItemDto {
  readonly entryId: string
  readonly installmentId: string | null
  /** `debit`: carinin borcu, `credit`: carinin alacağı */
  readonly side: 'debit' | 'credit'
  readonly docType: 'invoice' | 'payment' | 'opening' | 'instrument' | 'instrument_return'
  /** Fatura kaleminde fatura türü (iade ayrımı) */
  readonly invoiceType: InvoiceTypeDto | null
  readonly docId: string
  readonly docNo: string
  readonly date: string
  readonly dueDate: string
  readonly currencyCode: string
  readonly amount: string
  readonly residual: string
}

export interface PaymentDetailDto extends PaymentDto {
  /** Taslaktaki dağıtım planı (kesinleşince boş; `settlements` esastır) */
  readonly allocations: ReadonlyArray<{
    readonly invoiceId: string
    readonly installmentId: string | null
    readonly amount: string
  }>
  /** Taslakta seçilebilecek açık fatura kalemleri (hesabın para biriminde, en eski vade önce) */
  readonly candidates: readonly OpenItemDto[]
  readonly settlements: readonly SettlementDto[]
}

export interface PaymentFilter {
  readonly direction: PaymentDirectionDto
  readonly partnerId?: string
  readonly status?: PaymentStatusDto
  /** true: yalnızca dağıtılmamış tutarı olanlar (avanslar) */
  readonly open?: boolean
}

type Ref = { readonly id: string; readonly version: number }

/** İzin: finance.payment.read */
export const ListPayments = defineQuery<PaymentFilter, PaymentDto[]>('finance.list-payments.v1')
/** İzin: finance.payment.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PagePayments = defineQuery<PaymentFilter & { readonly grid: PageRequest }, PageResult<PaymentDto>>('finance.page-payments.v1')
export const GetPayment = defineQuery<{ readonly id: string }, PaymentDetailDto>('finance.get-payment.v1')
export const ExportPayments = defineQuery<
  PaymentFilter,
  { readonly columns: Array<{ key: string; label: string }>; readonly rows: Array<Record<string, string>> }
>('finance.export-payments.v1')
/** Cari seçimi (rol süzülmez: müşteriye iade, tedarikçiden tahsilat da olabilir). */
export const ListPaymentPartners = defineQuery<
  Record<string, never>,
  ReadonlyArray<{ readonly id: string; readonly code: string; readonly name: string }>
>('finance.list-payment-partners.v1')
/** İzin: finance.payment.create */
export const CreatePayment = defineCommand<
  PaymentInput & { readonly direction: PaymentDirectionDto },
  PaymentDetailDto
>('finance.create-payment.v1')
export const UpdatePayment = defineCommand<PaymentInput & Ref, PaymentDetailDto>('finance.update-payment.v1')
export const DeletePayment = defineCommand<{ readonly id: string }, void>('finance.delete-payment.v1')
/** İzin: finance.payment.post */
export const PostPayment = defineCommand<Ref, PaymentDetailDto>('finance.post-payment.v1')
export const RegisterPayment = defineCommand<RegisterPaymentInput, PaymentDetailDto>('finance.register-payment.v1')
/** İzin: finance.payment.cancel. Kapatmaları geri alır, cari ve kasa/bankaya ters kayıt yazar. */
export const CancelPayment = defineCommand<Ref & { readonly reason: string }, PaymentDetailDto>(
  'finance.cancel-payment.v1'
)

/** İzin: finance.ledger.read */
export const GetOpenItems = defineQuery<{ readonly partnerId: string }, OpenItemDto[]>('finance.get-open-items.v1')
export const ListSettlements = defineQuery<{ readonly partnerId: string }, SettlementDto[]>(
  'finance.list-settlements.v1'
)
/** İzin: finance.payment.post. Dağıtılmamış tahsilat ve ödemeleri açık faturalara FIFO ile dağıtır. */
export const ReconcilePartner = defineCommand<{ readonly partnerId: string }, { readonly matched: number }>(
  'finance.reconcile-partner.v1'
)
/** İzin: finance.payment.post. İki açık hareketi elle kapatır (iade, avans veya alacak-borç mahsubu). */
export const ReconcileEntries = defineCommand<
  { readonly debitEntryId: string; readonly creditEntryId: string; readonly amount?: string },
  { readonly matched: number }
>('finance.reconcile-entries.v1')
/** İzin: finance.payment.post */
export const UndoReconciliation = defineCommand<{ readonly id: string }, void>('finance.undo-reconciliation.v1')
