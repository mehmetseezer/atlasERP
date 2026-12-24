/**
 * Finansın genişleme noktaları (Modül Kitapçığı finance, "Sözleşmeler · Genişleme noktası").
 * Finance katkı yapan modülleri bilmez: accounting dönem kontrolünü, edocument numara biçimini
 * ve iptal onayını bu noktalara katkıyla sağlar.
 */
import { defineDecisionPoint, defineProviderPoint } from '@atlas/sdk'

/** İş kuralı 14: kapalı muhasebe dönemine tarihli belge kesinleştirilemez. */
export const CanPostOnDate = defineDecisionPoint<{
  readonly date: string
  /** `invoice`, `vendor_bill`, `payment`… */
  readonly documentType: string
  readonly documentId: string
}>('finance.can-post-on-date')

/** İş kuralı 5: e-belgesi gönderilmiş faturanın iptali edocument onayına bağlıdır. */
export const CanCancelInvoice = defineDecisionPoint<{
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly type: string
}>('finance.can-cancel-invoice')

/** İş kuralı 1: e-belge kullanan şirkette numara biçimini edocument verir (3 harf + yıl + 9 hane). */
export const InvoiceNumbering = defineProviderPoint<
  { readonly invoiceId: string; readonly type: string; readonly date: string },
  string
>('finance.invoice-numbering')
