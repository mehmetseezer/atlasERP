/**
 * Finansın genişleme noktaları (Modül Kitapçığı finance, "Sözleşmeler · Genişleme noktası").
 * Finance katkı yapan modülleri bilmez: accounting dönem kontrolünü, edocument numara biçimini
 * ve iptal onayını bu noktalara katkıyla sağlar.
 */
import { defineDecisionPoint, definePanelSlot, defineProviderPoint } from '@atlas/sdk'

/** İş kuralı 14: kapalı muhasebe dönemine tarihli belge kesinleştirilemez. */
export const CanPostOnDate = defineDecisionPoint<{
  readonly date: string
  /** `invoice`, `vendor_bill`, `payment`… */
  readonly documentType: string
  readonly documentId: string
}>('finance.can-post-on-date')

/**
 * İş kuralı 15: kaynak satır için faturalanabilir miktarın aşılmasını kaynak modül denetler. Kaynağı
 * olan satırlar kesinleştirmeden önce sorulur; kaynağı tanımayan modül izin verir.
 */
export const CanPostInvoice = defineDecisionPoint<{
  readonly invoiceId: string
  readonly type: string
  readonly lines: ReadonlyArray<{
    readonly source: { readonly module: string; readonly type: string; readonly id: string; readonly lineId: string }
    /** Bu faturada kaynak satırın toplam miktarı */
    readonly qty: string
    /** Aynı kaynak satırın kesinleşmiş diğer faturalardaki toplamı */
    readonly invoicedQty: string
  }>
}>('finance.can-post-invoice')

/** İş kuralı 5: e-belgesi gönderilmiş faturanın iptali edocument onayına bağlıdır. */
export const CanCancelInvoice = defineDecisionPoint<{
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly type: string
}>('finance.can-cancel-invoice')

/** Fatura ekranında başka modüllerin paneli (ör. accounting: muhasebe kaydı). */
export const InvoicePanel = definePanelSlot<{
  readonly invoiceId: string
  readonly type: string
  readonly status: string
}>('finance.invoice-panel')

/** İş kuralı 1: e-belge kullanan şirkette numara biçimini edocument verir (3 harf + yıl + 9 hane). */
export const InvoiceNumbering = defineProviderPoint<
  { readonly invoiceId: string; readonly type: string; readonly date: string },
  string
>('finance.invoice-numbering')

/**
 * İş kuralı 4: sevk edildiği hâlde faturası kesinleşmemiş irsaliyeler. Kaynak modül (sales) sağlar;
 * finance süreyi ve uyarıyı uygular.
 */
export const UninvoicedDispatches = defineProviderPoint<
  Record<string, never>,
  ReadonlyArray<{
    readonly dispatchNo: string
    /** Fiili sevk tarihi (YYYY-AA-GG) */
    readonly date: string
    readonly partnerId: string
    /** Kaynak belgenin numarası ve ekran yolu */
    readonly sourceNo: string
    readonly href: string
  }>
>('finance.uninvoiced-dispatches')
