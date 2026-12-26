import type { PublicLinkAccess } from './public-links.ts'
import type { Principal } from '@atlas/kernel'
import type { PublishFn } from './events.ts'
import type { SequenceAccess } from './sequences.ts'
import type { ActivityAccess, AuditAnnotator } from './audit.ts'
import type { JobQueueAccess } from './job-queue.ts'
import type { ExtensionAccess } from './extension-access.ts'
import type { FileAccess } from './files.ts'
import type { FieldCrypto, SecretAccess } from './protection.ts'
import type { ParameterAccess } from './parameters.ts'
import type { CacheAccess, NotificationAccess } from './notifications.ts'
import type { CorrespondenceAccess, DocumentAccess } from './documents.ts'
import type { CustomFieldAccess } from './custom-fields.ts'

/**
 * Command/Query tanımları contracts/ altında durur; diğer modüller bunları
 * bus üzerinden çağırır (PDF 4.6, 6.1). Tip parametreleri yalnızca derleme
 * zamanında taşınır.
 */
export interface CommandDefinition<I, O> {
  readonly kind: 'command'
  readonly name: string
  /** @internal yalnızca tip taşıyıcı */
  readonly __types?: { input: I; output: O }
}

export interface QueryDefinition<I, O> {
  readonly kind: 'query'
  readonly name: string
  /** @internal yalnızca tip taşıyıcı */
  readonly __types?: { input: I; output: O }
}

export function defineCommand<I, O = void>(name: string): CommandDefinition<I, O> {
  return Object.freeze({ kind: 'command', name })
}

export function defineQuery<I, O>(name: string): QueryDefinition<I, O> {
  return Object.freeze({ kind: 'query', name })
}

/** Her handler ya bir permission bildirir ya da açıkça public işaretlenir (deny-by-default, PDF 3.7). */
export type HandlerAccess = { readonly permission: string } | { readonly public: true }

/** Handler'a bus tarafından verilen bağlam. Transaction'ı bus açar; handler açmaz. */
export interface HandlerContext {
  readonly correlationId: string
  readonly principal: Principal | undefined
  readonly companyId: string | undefined
  now(): Date
  /** Yeni ULID kimliği. */
  newId(): string
  /** Integration event'i aynı transaction'da outbox'a yazar (yalnızca command'larda; PDF 6.2). */
  readonly publish: PublishFn
  /** Belge numarası (command'da `next`, query'de yalnızca `preview`). */
  readonly sequences: SequenceAccess
  /** Command'ın audit kaydına kaynak ve değişiklik farkı ekler (query'de etkisizdir). */
  readonly audit: AuditAnnotator
  /** Kayıt etkinlik akışı: sistem notu ve takipçi (query'de hata verir). */
  readonly activity: ActivityAccess
  /** Kaydın alanı olan dosyalar (ör. ürün görseli); yazma yalnızca command'da. */
  readonly files: FileAccess
  /** Arka plan işi kuyruğa alır (command transaction'ıyla birlikte; query'de hata verir). */
  readonly jobs: JobQueueAccess
  /** Modülün kendi genişleme noktalarını çalıştırır (karar ve sağlayıcı). */
  readonly extensions: ExtensionAccess
  /** Modülün kendi gizli değerleri (entegrasyon parolaları vb.). */
  readonly secrets: SecretAccess
  /** Hassas alanlar için uygulama seviyesinde şifreleme. */
  readonly crypto: FieldCrypto
  /** Tarihli parametreler (KDV oranları, sınırlar); belge tarihine göre okunur. */
  readonly parameters: ParameterAccess
  /** Kullanıcılara bildirim (command transaction'ıyla; query'de hata verir). */
  readonly notifications: NotificationAccess
  /** Belge modelinden PDF üretir (ADR-0041). */
  readonly documents: DocumentAccess
  /** Kayda bağlı e-posta (ADR-0024); gönderim yalnızca command'da. */
  readonly correspondence: CorrespondenceAccess
  /** Kaydın dışarıya açık adresi (ADR-0042); yalnızca command'da. */
  readonly publicLinks: PublicLinkAccess
  /** Modül ve şirket kapsamlı önbellek. */
  readonly cache: CacheAccess
  /** Özel alan değerleri (ADR-0010); yazma command transaction'ı içinde. */
  readonly customFields: CustomFieldAccess
  /** Transaction başarıyla commit edilince çalışır (yalnızca command; önbellek temizliği vb.). */
  afterCommit(fn: () => void | Promise<void>): void
  /**
   * Çağıran bu izne aktif şirkette sahip mi? Kayıt kuralları için (ör. "yalnızca
   * kendi müşterileri"): handler erişim izni yine bus'ta denetlenir.
   */
  can(permission: string): Promise<boolean>
}

export interface CommandHandlerRegistration<I, O> {
  readonly command: CommandDefinition<I, O>
  readonly access: HandlerAccess
  /** Şirket bağlamı gerekmiyorsa false (varsayılan: true). */
  readonly requiresCompany?: boolean
  /** Girdiyi doğrular/dönüştürür; hata fırlatırsa transaction açılmaz (422). */
  validate?(input: unknown): I
  handle(input: I, ctx: HandlerContext): Promise<O> | O
}

export interface QueryHandlerRegistration<I, O> {
  readonly query: QueryDefinition<I, O>
  readonly access: HandlerAccess
  readonly requiresCompany?: boolean
  validate?(input: unknown): I
  handle(input: I, ctx: Omit<HandlerContext, 'publish'>): Promise<O> | O
}

export interface DispatchOptions {
  /**
   * Tekrar koruması anahtarı. Aynı command + şirket + anahtar ile ikinci çağrı handler'ı
   * çalıştırmaz, ilk sonucu döner; girdi farklıysa ConflictError fırlatır. Sonuç JSON'a
   * çevrilebilir olmalıdır. Kayıtlar inbox saklama süresi kadar tutulur.
   */
  readonly idempotencyKey?: string
}

export interface CommandBus {
  dispatch<I, O>(command: CommandDefinition<I, O>, input: I, options?: DispatchOptions): Promise<O>
}

export interface QueryBus {
  ask<I, O>(query: QueryDefinition<I, O>, input: I): Promise<O>
}
