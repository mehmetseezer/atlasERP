/** Ödeme önerisi: vadesi gelen satıcı faturalarının topluca ödenmesi ve banka talimat dosyası. */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface PaymentRunDto {
  readonly id: string
  readonly number: string
  readonly date: string
  readonly bankAccountId: string
  readonly bankAccountName: string
  readonly currencyCode: string
  readonly dueUntil: string
  readonly status: 'draft' | 'posted'
  /** Seçili satırların toplamı */
  readonly total: string
  readonly partnerCount: number
  readonly version: number
}
export interface PaymentRunLineDto {
  readonly id: string
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly dueDate: string
  /** Faturanın (taksitin) bugünkü açık tutarı */
  readonly residual: string
  readonly amount: string
  readonly selected: boolean
}
export interface PaymentRunPartnerDto {
  readonly partnerId: string
  readonly partnerName: string
  /** Hesabın para birimindeki IBAN; cari kartında yoksa boş */
  readonly iban: string
  /** Seçili satırların toplamı */
  readonly total: string
  /** Cariye daha önce verilmiş avans ve alınmamış iade tutarı; ödemeden önce mahsup edilebilir */
  readonly offset: string
  readonly payment: { readonly id: string; readonly number: string; readonly status: string } | null
  readonly lines: readonly PaymentRunLineDto[]
}
export interface PaymentRunDetailDto extends PaymentRunDto {
  readonly partners: readonly PaymentRunPartnerDto[]
}
export interface PaymentRunFileDto {
  readonly fileName: string
  readonly contentType: string
  readonly content: string
}

type Ref = { readonly id: string; readonly version: number }

/** İzin: finance.payment.read */
export const ListPaymentRuns = defineQuery<Record<string, never>, PaymentRunDto[]>('finance.list-payment-runs.v1')
export const GetPaymentRun = defineQuery<{ readonly id: string }, PaymentRunDetailDto>('finance.get-payment-run.v1')
/** Hesabın para birimindeki, vadesi `dueUntil` gününe kadar gelen faturalardan taslak öneri açar. İzin: finance.payment.create */
export const CreatePaymentRun = defineCommand<
  { readonly bankAccountId: string; readonly dueUntil: string; readonly date?: string },
  PaymentRunDetailDto
>('finance.create-payment-run.v1')
/** Listede olmayan satır seçimden çıkar. İzin: finance.payment.create */
export const UpdatePaymentRun = defineCommand<
  Ref & { readonly date?: string; readonly lines: ReadonlyArray<{ readonly id: string; readonly amount: string }> },
  PaymentRunDetailDto
>('finance.update-payment-run.v1')
export const DeletePaymentRun = defineCommand<{ readonly id: string }, void>('finance.delete-payment-run.v1')
/** Her cariye tek ödeme kesinleştirir ve seçili faturaları kapatır. İzin: finance.payment.post */
export const PostPaymentRun = defineCommand<Ref, PaymentRunDetailDto>('finance.post-payment-run.v1')
/** Kesinleşmiş önerinin banka talimat dosyası; iptal edilen ödemeler girmez. İzin: finance.payment.post */
export const GetPaymentRunFile = defineQuery<{ readonly id: string; readonly format: 'pain001' | 'csv' }, PaymentRunFileDto>('finance.get-payment-run-file.v1')
