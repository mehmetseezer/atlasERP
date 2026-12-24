/**
 * Entegratör portu (Modül Kitapçığı edocument, "Entegratör adaptörü"). Çekirdek entegratörü tanımaz; her adaptör
 * bu portu uygular. Çağrılar ağ işlemidir: yalnızca arka plan işinden, transaction dışında yapılır.
 */
export interface ProviderContext {
  readonly environment: 'test' | 'live'
  readonly senderAlias: string
  /** Gizli değer kasasından; adaptör gerektirmiyorsa undefined */
  readonly credentials: string | undefined
}

export interface OutgoingDocument {
  readonly kind: 'efatura' | 'earsiv'
  readonly documentNo: string
  /** ETTN */
  readonly uuid: string
  readonly receiverVkn: string
  readonly receiverAlias: string
  readonly deliveryMethod: 'electronic' | 'paper'
  /** İmzasız UBL-TR */
  readonly xml: string
}

export interface ProviderStatus {
  readonly status: 'sent' | 'delivered' | 'accepted' | 'rejected' | 'error'
  readonly code: string
  readonly message: string
}

export interface TaxpayerInfo {
  readonly title: string
  readonly isEInvoiceUser: boolean
  readonly efaturaSince: string
  readonly aliases: readonly string[]
}

export interface EDocumentProvider {
  readonly code: string
  readonly name: string
  readonly description: string
  readonly supportsLive: boolean
  /**
   * Belgeyi iletir, entegratörün referansını döner. Aynı ETTN ikinci kez gelirse yeni belge açmamalı, ilk
   * referansı dönmelidir: yanıt alınamayan gönderim yeniden denenir.
   */
  send(document: OutgoingDocument, ctx: ProviderContext): Promise<{ readonly ref: string }>
  getStatus(ref: string, ctx: ProviderContext): Promise<ProviderStatus>
  /** e-Arşiv faturayı iptal eder */
  cancel(ref: string, ctx: ProviderContext): Promise<void>
  queryTaxpayer(vkn: string, ctx: ProviderContext): Promise<TaxpayerInfo>
}

/** `transient`: ağ hatası, zaman aşımı; aynı belge sonra yeniden denenir. Değilse kullanıcı düzeltmesi gerekir. */
export class ProviderError extends Error {
  readonly transient: boolean
  readonly code: string
  constructor(message: string, options: { transient: boolean; code?: string }) {
    super(message)
    this.name = 'ProviderError'
    this.transient = options.transient
    this.code = options.code ?? ''
  }
}

/** Tanınmayan hata geçici sayılır: belge kaybolmaz, 10 denemeden sonra kullanıcıya düşer. */
export const providerFailure = (error: unknown): { transient: boolean; code: string; message: string } =>
  error instanceof ProviderError
    ? { transient: error.transient, code: error.code, message: error.message }
    : { transient: true, code: '', message: `Entegratöre ulaşılamadı: ${error instanceof Error ? error.message : String(error)}` }
