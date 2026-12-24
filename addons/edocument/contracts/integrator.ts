/**
 * Entegratör sözleşmesi (Modül Kitapçığı edocument, "Entegratör adaptörü"). e-Belge entegratörü tanımaz: her
 * entegratör, `edocument` modülüne bağımlı ayrı bir modüldür ve `EDocumentIntegrators` noktasına katkı yapar.
 *
 * ```ts
 * register(ctx) {
 *   ctx.extensions.provide(EDocumentIntegrators, () => [myProvider])
 * }
 * ```
 *
 * Çağrılar ağ işlemidir: yalnızca arka plan işinden, transaction dışında yapılır.
 */
import { defineProviderPoint } from '@atlas/sdk'

export type ProviderEnvironment = 'test' | 'live'

/** Entegratör ekranında doldurulan bağlantı bilgisi; ortam başına ayrı saklanır. */
export interface ProviderField {
  /** Küçük harf, rakam ve tire: "kullanici-adi" */
  readonly key: string
  readonly label: string
  /** `password` gizli değer kasasında tutulur ve ekranda gösterilmez. */
  readonly type: 'text' | 'url' | 'password' | 'select'
  readonly required?: boolean
  readonly hint?: string
  /** Yalnızca `select` için */
  readonly options?: ReadonlyArray<{ readonly value: string; readonly label: string }>
  /** Hiç kaydedilmemişse formda önerilen değer (ör. ortamın servis adresi) */
  readonly defaults?: Partial<Record<ProviderEnvironment, string>>
}

export interface ProviderContext {
  readonly environment: ProviderEnvironment
  readonly senderAlias: string
  /** `fields` ile istenen değerler, şifreler dahil; doldurulmayan alan boş metindir */
  readonly settings: Readonly<Record<string, string>>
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
  /** Kurulumda benzersiz; küçük harf, rakam ve tire. Belgelerde saklanır, sonradan değiştirilmez. */
  readonly code: string
  readonly name: string
  readonly description: string
  readonly environments: readonly ProviderEnvironment[]
  readonly fields: readonly ProviderField[]
  /**
   * Belgeyi iletir, entegratörün referansını döner. Aynı ETTN ikinci kez gelirse yeni belge açmamalı, ilk
   * referansı dönmelidir: yanıt alınamayan gönderim yeniden denenir.
   */
  send(document: OutgoingDocument, ctx: ProviderContext): Promise<{ readonly ref: string }>
  getStatus(ref: string, ctx: ProviderContext): Promise<ProviderStatus>
  /** e-Arşiv faturayı iptal eder */
  cancel(ref: string, ctx: ProviderContext): Promise<void>
  queryTaxpayer(vkn: string, ctx: ProviderContext): Promise<TaxpayerInfo>
  /** "Bağlantıyı sına": belge göndermeden oturum açmayı dener; başarısızsa ProviderError fırlatır. */
  testConnection(ctx: ProviderContext): Promise<void>
}

/** Kurulu entegratörler; her modül bir ya da birkaç entegratör ekler. */
export const EDocumentIntegrators = defineProviderPoint<Record<string, never>, readonly EDocumentProvider[]>(
  'edocument.integrators'
)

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
