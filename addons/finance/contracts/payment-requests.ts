/** Ödeme talepleri: başka modülün cari hesabı olmayan alacaklı (personel) için açtığı ödeme (ADR-0030). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export const PaymentRequestStatusOptions = translated([
  { value: 'open', label: 'Ödenecek' },
  { value: 'paid', label: 'Ödendi' },
  { value: 'cancelled', label: 'İptal' },
] as const)
export type PaymentRequestStatus = (typeof PaymentRequestStatusOptions)[number]['value']

export interface PaymentRequestSource {
  /** Kaynak belgenin türü ve kimliği; bir kaynağın tek talebi olur */
  readonly sourceType: string
  readonly sourceId: string
}
export interface PaymentRequestInput extends PaymentRequestSource {
  readonly sourceNo: string
  readonly payeeName: string
  /** TL */
  readonly amount: string
  readonly dueDate: string
  readonly description?: string
}
export interface PaymentRequestDto extends PaymentRequestInput {
  readonly id: string
  readonly currencyCode: string
  readonly description: string
  readonly status: PaymentRequestStatus
  readonly cashEntryId: string | null
}

/** İzin: finance.payment-request.create. Aynı kaynak için yinelenirse var olan talep döner; iptal edilmiş talep yeniden açılır. */
export const CreatePaymentRequest = defineCommand<PaymentRequestInput, PaymentRequestDto>('finance.create-payment-request.v1')
/** İzin: finance.payment-request.create. Ödenmiş talep iptal edilemez; önce ödeme fişi iptal edilir. Açık talep geri çekildiyse `true` döner. */
export const CancelPaymentRequest = defineCommand<PaymentRequestSource, boolean>('finance.cancel-payment-request.v1')
/** İzin: finance.payment-request.read */
export const ListPaymentRequests = defineQuery<{ readonly status: PaymentRequestStatus }, PaymentRequestDto[]>('finance.list-payment-requests.v1')
/**
 * İzin: finance.payment-request.pay ve seçilen kasa ya da banka hesabında işlem izni. Seçilenlerin toplamı tek çıkış
 * fişiyle ödenir; fiş iptal edilirse talepler yeniden açılır.
 */
export const PayPaymentRequests = defineCommand<
  { readonly ids: readonly string[]; readonly cashboxId?: string; readonly bankAccountId?: string; readonly date?: string },
  { readonly cashEntryId: string; readonly paid: number }
>('finance.pay-payment-requests.v1')
